const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Pool } = require("pg");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

loadEnvFile(path.join(__dirname, ".env"));

const geoPages = require("./geo-pages");

const PORT = Number(process.env.PORT || 5173);
const SITE_HOST = (process.env.SITE_HOST || "https://wxpost.aieducenter.com").replace(/\/+$/, "");
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";
const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";
const OPENAI_BASE_URL = normalizeBaseUrl(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1");
const MAX_BODY_BYTES = 2_100_000;
const MAX_RAW_FETCH_BYTES = 12_000_000;
const MAX_DISTILLED_REFERENCE_BYTES = 420_000;
const MAX_AI_REFERENCE_BYTES = 55_000;
const FETCH_TIMEOUT_MS = 12_000;
const AI_CONNECT_TIMEOUT_MS = 60_000;
const AI_IDLE_TIMEOUT_MS = 60_000;

const JWT_SECRET = process.env.JWT_SECRET || (() => {
  const s = crypto.randomBytes(48).toString("hex");
  console.warn("[auth] JWT_SECRET not set — sessions reset on restart. Set JWT_SECRET in env for persistence.");
  return s;
})();
const BCRYPT_ROUNDS = 10;
const SESSION_COOKIE = "wxpost_token";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const PASSWORD_RESET_APP_URL = "https://wxpost.siounexzhao.com";
const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;
const passwordResetLimits = new Map();

const pool = new Pool(
  process.env.REPLIT_DEPLOYMENT
    ? { ssl: { rejectUnauthorized: false } }
    : {}
);

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL DEFAULT 'custom',
      name TEXT NOT NULL,
      family TEXT NOT NULL DEFAULT 'insight',
      description TEXT DEFAULT '',
      tags JSONB DEFAULT '[]',
      colors JSONB NOT NULL DEFAULT '{}',
      rhythm JSONB NOT NULL DEFAULT '{}',
      design JSONB,
      schema_version INTEGER DEFAULT 2,
      ai_summary JSONB,
      ai_model TEXT DEFAULT '',
      ai_fingerprint TEXT DEFAULT '',
      is_builtin BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title TEXT DEFAULT '未命名稿件',
      content_input TEXT DEFAULT '',
      html_output TEXT DEFAULT '',
      template_name TEXT DEFAULT '',
      engine TEXT DEFAULT '',
      metadata JSONB DEFAULT '{}',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_documents_user_id ON documents(user_id)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS image_assets (
      id TEXT PRIMARY KEY,
      name TEXT DEFAULT '',
      mime_type TEXT DEFAULT 'image/png',
      data_url TEXT NOT NULL,
      size INTEGER DEFAULT 0,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      guest_id TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_image_assets_user_id ON image_assets(user_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_image_assets_guest_id ON image_assets(guest_id)`);
  // Add user_id to templates if missing (idempotent)
  await pool.query(`ALTER TABLE templates ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_templates_user_id ON templates(user_id)`);
  // Add is_admin column to users if missing (idempotent)
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT false`);
  // Add user management columns if missing
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_disabled BOOLEAN DEFAULT false`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT DEFAULT 'free'`);
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS showcase_cases (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT DEFAULT '',
      description TEXT DEFAULT '',
      before_html TEXT DEFAULT '',
      after_html TEXT NOT NULL,
      document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      sort_order INTEGER DEFAULT 0,
      is_published BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_showcase_published ON showcase_cases(is_published, sort_order)`);
  await pool.query(`ALTER TABLE showcase_cases ADD COLUMN IF NOT EXISTS source_url TEXT DEFAULT ''`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Plans (subscription tier definitions)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS plans (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price_monthly INTEGER DEFAULT 0,
      price_yearly INTEGER DEFAULT 0,
      currency TEXT DEFAULT 'CNY',
      features JSONB DEFAULT '[]',
      is_active BOOLEAN DEFAULT true,
      sort_order INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Manual orders (payment records)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      plan_code TEXT NOT NULL,
      amount INTEGER NOT NULL,
      currency TEXT DEFAULT 'CNY',
      period TEXT DEFAULT 'monthly',
      note TEXT DEFAULT '',
      status TEXT DEFAULT 'paid',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id)`);
  // AI providers
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_providers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      base_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      is_active BOOLEAN DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // AI models
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_models (
      id SERIAL PRIMARY KEY,
      provider_id INTEGER REFERENCES ai_providers(id) ON DELETE CASCADE,
      model_id TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      max_tokens INTEGER DEFAULT 4096,
      is_enabled BOOLEAN DEFAULT true,
      notes TEXT DEFAULT '',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // AI prompts (versioned: draft / published / archived)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_prompts (
      id SERIAL PRIMARY KEY,
      prompt_key TEXT NOT NULL,
      content TEXT NOT NULL,
      status TEXT DEFAULT 'draft',
      version INTEGER DEFAULT 1,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      published_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_ai_prompts_key ON ai_prompts(prompt_key)`);

  // Seed site_config and showcase_cases from JSON seed files if tables are empty
  await seedFromFiles();
}
initDb().catch((e) => console.error("[db] init failed:", e.message));

async function seedFromFiles() {
  try {
    // Seed site_config
    const { rows: sc } = await pool.query("SELECT COUNT(*) FROM site_config");
    if (parseInt(sc[0].count) === 0) {
      const scFile = path.join(__dirname, "seed-data", "site-config.json");
      if (fs.existsSync(scFile)) {
        const lines = fs.readFileSync(scFile, "utf8").split("\n").filter(Boolean);
        for (const line of lines) {
          const { key, value } = JSON.parse(line);
          await pool.query(
            `INSERT INTO site_config (key, value, updated_at) VALUES ($1, $2, NOW())
             ON CONFLICT (key) DO NOTHING`,
            [key, value]
          );
        }
        console.log(`[seed] site_config: inserted ${lines.length} rows`);
      }
    }
    // Seed showcase_cases
    const { rows: sh } = await pool.query("SELECT COUNT(*) FROM showcase_cases");
    if (parseInt(sh[0].count) === 0) {
      const shFile = path.join(__dirname, "seed-data", "showcase-cases.json");
      if (fs.existsSync(shFile)) {
        const lines = fs.readFileSync(shFile, "utf8").split("\n").filter(Boolean);
        for (const line of lines) {
          const c = JSON.parse(line);
          await pool.query(
            `INSERT INTO showcase_cases
               (title, category, description, before_html, after_html, source_url, sort_order, is_published)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [c.title, c.category || "", c.description || "",
             c.before_html || "", c.after_html || "", c.source_url || "",
             c.sort_order ?? 0, c.is_published ?? false]
          );
        }
        console.log(`[seed] showcase_cases: inserted ${lines.length} rows`);
      }
    }
    // Ensure designated admin account always has admin privileges
    await pool.query(
      "UPDATE users SET is_admin = true WHERE email = $1",
      ["siounex@qq.com"]
    );
  } catch (e) {
    console.error("[seed] seedFromFiles failed:", e.message);
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf"
};

const LAYOUT_SCHEMA = {
  type: "object",
  properties: {
    analysis: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["research", "business", "tech", "education", "event", "story", "brand", "data", "general"]
        },
        typeLabel: { type: "string" },
        tone: { type: "string" },
        audience: { type: "string" },
        readingPath: { type: "string" },
        rationale: { type: "string" }
      },
      required: ["type", "typeLabel", "tone", "audience", "readingPath", "rationale"],
      additionalProperties: false
    },
    decision: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["use_existing", "generate_new"] },
        selectedTemplateId: { type: "string" },
        density: { type: "string", enum: ["compact", "balanced", "relaxed"] },
        reason: { type: "string" }
      },
      required: ["mode", "selectedTemplateId", "density", "reason"],
      additionalProperties: false
    },
    template: {
      type: "object",
      properties: {
        schemaVersion: { type: "integer", enum: [2] },
        id: { type: "string" },
        name: { type: "string" },
        family: {
          type: "string",
          enum: ["insight", "business", "tech", "human", "event", "education", "brand", "data"]
        },
        description: { type: "string" },
        tags: {
          type: "array",
          items: { type: "string" }
        },
        colors: {
          type: "object",
          properties: {
            page: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            panel: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            ink: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            muted: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            accent: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            accent2: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            soft: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
            line: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }
          },
          required: ["page", "panel", "ink", "muted", "accent", "accent2", "soft", "line"],
          additionalProperties: false
        },
        rhythm: {
          type: "object",
          properties: {
            paragraph: { type: "integer" },
            line: { type: "number" },
            gap: { type: "integer" },
            radius: { type: "integer" }
          },
          required: ["paragraph", "line", "gap", "radius"],
          additionalProperties: false
        },
        design: {
          type: "object",
          properties: {
            hero: {
              type: "object",
              properties: {
                layout: { type: "string", enum: ["panel", "banner", "minimal", "centered", "poster"] },
                ornament: { type: "string", enum: ["bar", "pill", "corner", "number", "none"] },
                align: { type: "string", enum: ["left", "center"] }
              },
              required: ["layout", "ornament", "align"],
              additionalProperties: false
            },
            heading: {
              type: "object",
              properties: {
                style: { type: "string", enum: ["bar", "badge", "numbered", "centered", "underline", "boxed"] },
                numbering: { type: "string", enum: ["decimal", "hash", "none"] }
              },
              required: ["style", "numbering"],
              additionalProperties: false
            },
            quote: {
              type: "object",
              properties: {
                style: { type: "string", enum: ["left-border", "card", "centered", "speech", "highlight"] },
                emphasis: { type: "string", enum: ["soft", "strong"] }
              },
              required: ["style", "emphasis"],
              additionalProperties: false
            },
            list: {
              type: "object",
              properties: {
                style: { type: "string", enum: ["card", "checklist", "timeline", "plain"] },
                marker: { type: "string", enum: ["dot", "number", "check", "dash"] }
              },
              required: ["style", "marker"],
              additionalProperties: false
            },
            image: {
              type: "object",
              properties: {
                style: { type: "string", enum: ["clean", "framed", "card", "poster"] },
                defaultWidth: { type: "integer" }
              },
              required: ["style", "defaultWidth"],
              additionalProperties: false
            },
            divider: {
              type: "object",
              properties: {
                style: { type: "string", enum: ["line", "dots", "bar", "none"] }
              },
              required: ["style"],
              additionalProperties: false
            }
          },
          required: ["hero", "heading", "quote", "list", "image", "divider"],
          additionalProperties: false
        }
      },
      required: ["schemaVersion", "id", "name", "family", "description", "tags", "colors", "rhythm", "design"],
      additionalProperties: false
    },
    suggestions: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["analysis", "decision", "template", "suggestions"],
  additionalProperties: false
};

const TEMPLATE_LEARNING_SCHEMA = {
  type: "object",
  properties: {
    template: LAYOUT_SCHEMA.properties.template,
    summary: {
      type: "object",
      properties: {
        styleName: { type: "string" },
        visualDNA: { type: "string" },
        layoutRules: {
          type: "array",
          items: { type: "string" }
        },
        suitableFor: {
          type: "array",
          items: { type: "string" }
        }
      },
      required: ["styleName", "visualDNA", "layoutRules", "suitableFor"],
      additionalProperties: false
    }
  },
  required: ["template", "summary"],
  additionalProperties: false
};

const NATIVE_LAYOUT_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    html: { type: "string" },
    plainText: { type: "string" },
    designSummary: {
      type: "object",
      properties: {
        styleName: { type: "string" },
        visualDNA: { type: "string" },
        layoutRules: {
          type: "array",
          items: { type: "string" }
        },
        colorRationale: { type: "string" }
      },
      required: ["styleName", "visualDNA", "layoutRules", "colorRationale"],
      additionalProperties: false
    },
    warnings: {
      type: "array",
      items: { type: "string" }
    }
  },
  required: ["title", "html", "plainText", "designSummary", "warnings"],
  additionalProperties: false
};

// ── Auth helpers ──────────────────────────────────────────────────────────────
function parseCookies(str) {
  const out = {};
  if (!str) return out;
  for (const pair of str.split(";")) {
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    out[pair.slice(0, eq).trim()] = decodeURIComponent(pair.slice(eq + 1).trim());
  }
  return out;
}

function getAuthUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  try { return jwt.verify(token, JWT_SECRET); } catch { return null; }
}

function requireAuth(req, res) {
  const user = getAuthUser(req);
  if (!user) { sendJson(res, 401, { error: "请先登录" }); return null; }
  return user;
}

function setSessionCookie(res, token) {
  res.setHeader("Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Strict`);
}

// ── Auth handlers ─────────────────────────────────────────────────────────────
async function handleAuthRegister(req, res) {
  const body = await readJsonBody(req);
  const { email, password, displayName } = body || {};
  if (!email || !password) return sendJson(res, 400, { error: "请提供邮箱和密码" });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: "邮箱格式无效" });
  if (password.length < 8) return sendJson(res, 400, { error: "密码至少 8 位" });
  try {
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const { rows } = await pool.query(
      "INSERT INTO users (email, password_hash, display_name) VALUES ($1,$2,$3) RETURNING id,email,display_name,created_at",
      [email.toLowerCase().trim(), hash, (displayName || "").trim()]
    );
    const u = rows[0];
    const token = jwt.sign({ userId: u.id, email: u.email, isAdmin: !!u.is_admin }, JWT_SECRET, { expiresIn: "30d" });
    setSessionCookie(res, token);
    sendJson(res, 201, { user: { id: u.id, email: u.email, displayName: u.display_name, isAdmin: !!u.is_admin } });
  } catch (e) {
    if (e.code === "23505") return sendJson(res, 409, { error: "该邮箱已注册" });
    throw e;
  }
}

async function handleAuthLogin(req, res) {
  const body = await readJsonBody(req);
  const { email, password } = body || {};
  if (!email || !password) return sendJson(res, 400, { error: "请提供邮箱和密码" });
  const { rows } = await pool.query("SELECT * FROM users WHERE email=$1", [email.toLowerCase().trim()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash)))
    return sendJson(res, 401, { error: "邮箱或密码错误" });
  const token = jwt.sign({ userId: u.id, email: u.email, isAdmin: !!u.is_admin }, JWT_SECRET, { expiresIn: "30d" });
  setSessionCookie(res, token);
  sendJson(res, 200, { user: { id: u.id, email: u.email, displayName: u.display_name, isAdmin: !!u.is_admin } });
}

function rateLimitPasswordReset(key, limit) {
  const now = Date.now();
  for (const [savedKey, entry] of passwordResetLimits) {
    if (now - entry.startedAt >= PASSWORD_RESET_WINDOW_MS) passwordResetLimits.delete(savedKey);
  }
  if (passwordResetLimits.size > 10000) passwordResetLimits.clear();

  const entry = passwordResetLimits.get(key);
  if (!entry || now - entry.startedAt >= PASSWORD_RESET_WINDOW_MS) {
    passwordResetLimits.set(key, { startedAt: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function passwordResetSigningKey(passwordHash) {
  return crypto.createHmac("sha256", passwordHash).update("wxpost-password-reset-v1").digest();
}

async function sendPasswordResetEmail(recipient, token) {
  const { ReplitConnectors } = require("@replit/connectors-sdk");
  const connectors = new ReplitConnectors();
  const resetUrl = `${PASSWORD_RESET_APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  const subject = "重置 wxpost 账户密码";
  const text = [
    "您好，",
    "",
    "我们收到了重置 wxpost 账户密码的请求。请在 15 分钟内打开以下链接设置新密码：",
    resetUrl,
    "",
    "如果这不是你发起的请求，请忽略此邮件。",
  ].join("\n");
  const rawMessage = [
    `To: ${recipient}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text, "utf8").toString("base64"),
  ].join("\r\n");
  const response = await connectors.proxy("google-mail", "/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(rawMessage, "utf8").toString("base64url") }),
  });
  if (!response.ok) {
    throw new Error(`Gmail returned HTTP ${response.status}`);
  }
}

async function handleRequestPasswordReset(req, res) {
  if (!process.env.REPLIT_DEPLOYMENT) {
    return sendJson(res, 503, { error: "请从已发布的生产站点发起密码重置。" });
  }
  const body = await readJsonBody(req);
  const email = String(body?.email || "").trim().toLowerCase();
  const forwardedFor = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const clientIp = forwardedFor || req.socket.remoteAddress || "unknown";
  const emailKey = crypto.createHash("sha256").update(email).digest("hex");

  if (!rateLimitPasswordReset(`ip:${clientIp}`, 20)
      || !rateLimitPasswordReset(`email:${emailKey}`, 5)) {
    return sendJson(res, 429, { error: "请求过于频繁，请 15 分钟后重试。" });
  }

  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    const { rows } = await pool.query(
      "SELECT id, email, password_hash FROM users WHERE email=$1",
      [email]
    );
    const user = rows[0];
    if (user) {
      try {
        const token = jwt.sign(
          { sub: String(user.id), purpose: "password-reset" },
          passwordResetSigningKey(user.password_hash),
          { expiresIn: "15m", issuer: "wxpost", audience: "password-reset" }
        );
        await sendPasswordResetEmail(user.email, token);
      } catch (error) {
        console.error("[auth] password reset email failed:", error.message);
      }
    }
  }

  // Keep the response identical whether or not the address has an account.
  sendJson(res, 200, { ok: true, message: "如果该邮箱已注册，重置链接已发送。" });
}

async function handleResetPassword(req, res) {
  const body = await readJsonBody(req);
  const token = String(body?.token || "");
  const password = typeof body?.password === "string" ? body.password : "";
  if (!token || password.length < 8) {
    return sendJson(res, 400, { error: "请提供有效链接和至少 8 位的新密码。" });
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    return sendJson(res, 400, { error: "密码不能超过 72 个 UTF-8 字节。" });
  }

  const decoded = jwt.decode(token);
  const userId = Number(decoded?.sub);
  if (!Number.isSafeInteger(userId) || userId <= 0 || decoded?.purpose !== "password-reset") {
    return sendJson(res, 400, { error: "重置链接无效或已过期，请重新申请。" });
  }

  const { rows } = await pool.query(
    "SELECT id, password_hash FROM users WHERE id=$1",
    [userId]
  );
  const user = rows[0];
  if (!user) return sendJson(res, 400, { error: "重置链接无效或已过期，请重新申请。" });

  try {
    jwt.verify(token, passwordResetSigningKey(user.password_hash), {
      issuer: "wxpost",
      audience: "password-reset",
    });
  } catch {
    return sendJson(res, 400, { error: "重置链接无效或已过期，请重新申请。" });
  }

  const newHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const updated = await pool.query(
    "UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash=$3 RETURNING id",
    [newHash, user.id, user.password_hash]
  );
  if (!updated.rowCount) {
    return sendJson(res, 400, { error: "重置链接已使用，请重新申请。" });
  }
  sendJson(res, 200, { ok: true, message: "密码已重置，请使用新密码登录。" });
}

async function handleAuthLogout(req, res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0`);
  sendJson(res, 200, { ok: true });
}

async function handleAuthMe(req, res) {
  const claim = getAuthUser(req);
  if (!claim) return sendJson(res, 401, { error: "未登录" });
  const { rows } = await pool.query(
    "SELECT id,email,display_name,is_admin,created_at FROM users WHERE id=$1", [claim.userId]);
  if (!rows[0]) return sendJson(res, 401, { error: "用户不存在" });
  const u = rows[0];
  // If DB admin status differs from JWT payload, re-issue cookie so
  // requireAdmin() (which reads JWT) stays in sync with the database.
  if (!!u.is_admin !== !!claim.isAdmin) {
    const newToken = jwt.sign(
      { userId: u.id, email: u.email, isAdmin: !!u.is_admin },
      JWT_SECRET, { expiresIn: "30d" }
    );
    setSessionCookie(res, newToken);
  }
  sendJson(res, 200, { user: { id: u.id, email: u.email, displayName: u.display_name, isAdmin: !!u.is_admin, is_admin: !!u.is_admin, createdAt: u.created_at } });
}

// ── Document handlers ─────────────────────────────────────────────────────────
async function handleListDocuments(req, res) {
  const user = requireAuth(req, res);
  if (!user) return;
  const urlObj = new URL(req.url, "http://localhost");
  const limit = Math.min(Number(urlObj.searchParams.get("limit") || 20), 100);
  const offset = Number(urlObj.searchParams.get("offset") || 0);
  const { rows } = await pool.query(
    "SELECT id,title,template_name,engine,created_at,updated_at FROM documents WHERE user_id=$1 ORDER BY updated_at DESC LIMIT $2 OFFSET $3",
    [user.userId, limit, offset]
  );
  const { rows: cnt } = await pool.query("SELECT COUNT(*)::int AS n FROM documents WHERE user_id=$1", [user.userId]);
  sendJson(res, 200, { documents: rows, total: cnt[0].n });
}

async function handleSaveDocument(req, res) {
  const user = requireAuth(req, res);
  if (!user) return;
  const body = await readJsonBody(req);
  const { title, contentInput, htmlOutput, templateName, engine, metadata } = body || {};
  const { rows } = await pool.query(
    "INSERT INTO documents (user_id,title,content_input,html_output,template_name,engine,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,title,created_at,updated_at",
    [user.userId, title || "未命名稿件", contentInput || "", htmlOutput || "", templateName || "", engine || "", JSON.stringify(metadata || {})]
  );
  sendJson(res, 201, { document: rows[0] });
}

async function handleGetDocument(req, res, docId) {
  const user = requireAuth(req, res);
  if (!user) return;
  const id = parseInt(docId);
  if (!id) return sendJson(res, 400, { error: "无效 ID" });
  const { rows } = await pool.query("SELECT * FROM documents WHERE id=$1 AND user_id=$2", [id, user.userId]);
  if (!rows[0]) return sendJson(res, 404, { error: "稿件不存在" });
  sendJson(res, 200, { document: rows[0] });
}

async function handleUpdateDocument(req, res, docId) {
  const user = requireAuth(req, res);
  if (!user) return;
  const id = parseInt(docId);
  if (!id) return sendJson(res, 400, { error: "无效 ID" });
  const body = await readJsonBody(req);
  const { title, contentInput, htmlOutput, templateName, engine, metadata } = body || {};
  const { rows } = await pool.query(
    `UPDATE documents SET
      title=COALESCE($3,title), content_input=COALESCE($4,content_input),
      html_output=COALESCE($5,html_output), template_name=COALESCE($6,template_name),
      engine=COALESCE($7,engine), metadata=COALESCE($8,metadata), updated_at=NOW()
     WHERE id=$1 AND user_id=$2 RETURNING id,title,updated_at`,
    [id, user.userId, title ?? null, contentInput ?? null, htmlOutput ?? null,
      templateName ?? null, engine ?? null, metadata ? JSON.stringify(metadata) : null]
  );
  if (!rows[0]) return sendJson(res, 404, { error: "稿件不存在" });
  sendJson(res, 200, { document: rows[0] });
}

async function handleDeleteDocument(req, res, docId) {
  const user = requireAuth(req, res);
  if (!user) return;
  const id = parseInt(docId);
  if (!id) return sendJson(res, 400, { error: "无效 ID" });
  const { rowCount } = await pool.query("DELETE FROM documents WHERE id=$1 AND user_id=$2", [id, user.userId]);
  if (!rowCount) return sendJson(res, 404, { error: "稿件不存在" });
  sendJson(res, 200, { ok: true });
}

// ── Showcase handlers ──────────────────────────────────────────────────────
async function handleGetShowcase(req, res) {
  const { rows } = await pool.query(
    "SELECT id,title,category,description,before_html,after_html,source_url,sort_order,created_at FROM showcase_cases WHERE is_published=true ORDER BY sort_order ASC, created_at DESC"
  );
  sendJson(res, 200, { cases: rows });
}

function requireAdmin(req, res) {
  const user = getAuthUser(req);
  if (!user) { sendJson(res, 401, { error: "请先登录" }); return null; }
  if (!user.isAdmin) { sendJson(res, 403, { error: "仅限管理员" }); return null; }
  return user;
}

async function handleAdminGetShowcase(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query(
    "SELECT * FROM showcase_cases ORDER BY sort_order ASC, created_at DESC"
  );
  sendJson(res, 200, { cases: rows });
}

async function handleAdminGetShowcaseItem(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query("SELECT * FROM showcase_cases WHERE id=$1", [parseInt(id)]);
  if (!rows[0]) return sendJson(res, 404, { error: "不存在" });
  sendJson(res, 200, { case: rows[0] });
}

async function handleAdminCreateShowcase(req, res) {
  if (!requireAdmin(req, res)) return;
  const body = await readJsonBody(req);
  if (!body?.title || !body?.after_html) return sendJson(res, 400, { error: "缺少必填字段" });
  const { rows } = await pool.query(
    `INSERT INTO showcase_cases (title, category, description, before_html, after_html, source_url, sort_order, is_published)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [body.title.trim(), body.category || "", body.description || "",
      body.before_html || "", body.after_html, body.source_url || "",
      Number(body.sort_order || 0), !!body.is_published]
  );
  sendJson(res, 201, { case: rows[0] });
}

async function handleAdminUpdateShowcase(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const body = await readJsonBody(req);
  const numId = parseInt(id);
  const fields = [];
  const vals = [];
  let i = 1;
  const allowed = ["title","category","description","before_html","after_html","source_url","sort_order","is_published"];
  for (const key of allowed) {
    if (key in body) { fields.push(`${key}=$${i++}`); vals.push(body[key]); }
  }
  if (!fields.length) return sendJson(res, 400, { error: "无字段更新" });
  fields.push(`updated_at=NOW()`);
  vals.push(numId);
  const { rows } = await pool.query(
    `UPDATE showcase_cases SET ${fields.join(",")} WHERE id=$${i} RETURNING *`, vals
  );
  if (!rows[0]) return sendJson(res, 404, { error: "不存在" });
  sendJson(res, 200, { case: rows[0] });
}

async function handleAdminDeleteShowcase(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const { rowCount } = await pool.query("DELETE FROM showcase_cases WHERE id=$1", [parseInt(id)]);
  if (!rowCount) return sendJson(res, 404, { error: "不存在" });
  sendJson(res, 200, { ok: true });
}

async function handleAdminStats(req, res) {
  if (!requireAdmin(req, res)) return;
  const [pub, users, docs, todayDocs, todayUsers, weekDocs] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS n FROM showcase_cases WHERE is_published=true"),
    pool.query("SELECT COUNT(*)::int AS n FROM users"),
    pool.query("SELECT COUNT(*)::int AS n FROM documents"),
    pool.query("SELECT COUNT(*)::int AS n FROM documents WHERE created_at >= NOW() - INTERVAL '1 day'"),
    pool.query("SELECT COUNT(*)::int AS n FROM users WHERE created_at >= NOW() - INTERVAL '1 day'"),
    pool.query("SELECT COUNT(*)::int AS n FROM documents WHERE created_at >= NOW() - INTERVAL '7 days'"),
  ]);
  // Daily active users (had doc activity in last 30 days)
  const dauRows = await pool.query(`
    SELECT DATE(created_at) AS day, COUNT(DISTINCT user_id)::int AS cnt
    FROM documents WHERE created_at >= NOW() - INTERVAL '30 days' AND user_id IS NOT NULL
    GROUP BY day ORDER BY day
  `);
  // Daily doc generation last 30 days
  const genRows = await pool.query(`
    SELECT DATE(created_at) AS day, COUNT(*)::int AS cnt
    FROM documents WHERE created_at >= NOW() - INTERVAL '30 days'
    GROUP BY day ORDER BY day
  `);
  // Plan breakdown
  const planRows = await pool.query(`
    SELECT COALESCE(plan,'free') AS plan, COUNT(*)::int AS cnt FROM users GROUP BY plan
  `);
  sendJson(res, 200, {
    published: pub.rows[0].n,
    users: users.rows[0].n,
    docs: docs.rows[0].n,
    todayDocs: todayDocs.rows[0].n,
    todayUsers: todayUsers.rows[0].n,
    weekDocs: weekDocs.rows[0].n,
    dauSeries: dauRows.rows,
    genSeries: genRows.rows,
    planBreakdown: planRows.rows,
  });
}

async function handleAdminListUsers(req, res) {
  if (!requireAdmin(req, res)) return;
  const url = new URL(req.url, "http://localhost");
  const q = url.searchParams.get("q") || "";
  const plan = url.searchParams.get("plan") || "";
  const limit = Math.min(parseInt(url.searchParams.get("limit") || "100"), 500);
  const offset = parseInt(url.searchParams.get("offset") || "0");
  const conditions = [];
  const params = [];
  if (q) { params.push(`%${q}%`); conditions.push(`(u.email ILIKE $${params.length} OR u.display_name ILIKE $${params.length})`); }
  if (plan) { params.push(plan); conditions.push(`COALESCE(u.plan,'free') = $${params.length}`); }
  const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
  params.push(limit, offset);
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.display_name, u.is_admin, u.is_disabled,
            COALESCE(u.plan,'free') AS plan, u.plan_expires_at, u.created_at,
            COUNT(d.id)::int AS doc_count
     FROM users u LEFT JOIN documents d ON d.user_id = u.id
     ${where}
     GROUP BY u.id ORDER BY u.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  const total = await pool.query(
    `SELECT COUNT(*)::int AS n FROM users u ${where}`,
    params.slice(0, params.length - 2)
  );
  sendJson(res, 200, { users: rows, total: total.rows[0].n });
}

async function handleAdminUpdateUser(req, res, userId) {
  if (!requireAdmin(req, res)) return;
  try {
    const payload = await readJsonBody(req);
    const me = getAuthUser(req);
    if (String(me?.userId) === String(userId) && payload.is_disabled === true) {
      return sendJson(res, 400, { error: "不能禁用自己的账户" });
    }
    const allowed = ["is_disabled", "is_admin", "plan", "plan_expires_at", "display_name"];
    const sets = [];
    const vals = [];
    for (const k of allowed) {
      if (payload[k] !== undefined) {
        vals.push(payload[k]);
        sets.push(`${k} = $${vals.length}`);
      }
    }
    if (payload.password !== undefined) {
      const pw = String(payload.password || "");
      if (pw.length < 8) return sendJson(res, 400, { error: "密码至少 8 位" });
      const hash = await bcrypt.hash(pw, BCRYPT_ROUNDS);
      vals.push(hash);
      sets.push(`password_hash = $${vals.length}`);
    }
    if (!sets.length) return sendJson(res, 400, { error: "no fields to update" });
    vals.push(userId);
    await pool.query(`UPDATE users SET ${sets.join(", ")} WHERE id = $${vals.length}`, vals);
    sendJson(res, 200, { ok: true });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
}

async function handleAdminListDocuments(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query(
    `SELECT d.id, d.title, d.content_input, d.html_output, d.template_name, d.updated_at, u.email AS user_email
     FROM documents d LEFT JOIN users u ON u.id=d.user_id
     ORDER BY d.updated_at DESC LIMIT 200`
  );
  sendJson(res, 200, { documents: rows });
}

// ── Plans handlers ────────────────────────────────────────────────────────────
async function handleAdminListPlans(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query("SELECT * FROM plans ORDER BY sort_order, id");
  sendJson(res, 200, { plans: rows });
}
async function handleAdminCreatePlan(req, res) {
  if (!requireAdmin(req, res)) return;
  const b = await readJsonBody(req);
  if (!b.code || !b.name) return sendJson(res, 400, { error: "code 和 name 必填" });
  const { rows } = await pool.query(
    `INSERT INTO plans (code, name, description, price_monthly, price_yearly, currency, features, is_active, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [b.code, b.name, b.description||'', b.price_monthly||0, b.price_yearly||0,
     b.currency||'CNY', JSON.stringify(b.features||[]), b.is_active!==false, b.sort_order||0]
  );
  sendJson(res, 201, { plan: rows[0] });
}
async function handleAdminUpdatePlan(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const b = await readJsonBody(req);
  const allowed = ["name","description","price_monthly","price_yearly","currency","features","is_active","sort_order"];
  const sets = []; const vals = [];
  for (const k of allowed) {
    if (b[k] !== undefined) {
      vals.push(k === "features" ? JSON.stringify(b[k]) : b[k]);
      sets.push(`${k}=$${vals.length}`);
    }
  }
  if (!sets.length) return sendJson(res, 400, { error: "无字段" });
  sets.push("updated_at=NOW()");
  vals.push(parseInt(id));
  const { rows } = await pool.query(`UPDATE plans SET ${sets.join(",")} WHERE id=$${vals.length} RETURNING *`, vals);
  if (!rows[0]) return sendJson(res, 404, { error: "不存在" });
  sendJson(res, 200, { plan: rows[0] });
}
async function handleAdminDeletePlan(req, res, id) {
  if (!requireAdmin(req, res)) return;
  await pool.query("DELETE FROM plans WHERE id=$1", [parseInt(id)]);
  sendJson(res, 200, { ok: true });
}

// ── Orders handlers ───────────────────────────────────────────────────────────
async function handleAdminListOrders(req, res) {
  if (!requireAdmin(req, res)) return;
  const url = new URL(req.url, "http://localhost");
  const q = url.searchParams.get("q") || "";
  const limit = Math.min(parseInt(url.searchParams.get("limit") || "100"), 500);
  const offset = parseInt(url.searchParams.get("offset") || "0");
  const conds = []; const params = [];
  if (q) { params.push(`%${q}%`); conds.push(`u.email ILIKE $${params.length}`); }
  const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
  params.push(limit, offset);
  const { rows } = await pool.query(
    `SELECT o.*, u.email AS user_email, u.display_name, cb.email AS created_by_email
     FROM orders o
     LEFT JOIN users u ON u.id = o.user_id
     LEFT JOIN users cb ON cb.id = o.created_by
     ${where}
     ORDER BY o.created_at DESC
     LIMIT $${params.length-1} OFFSET $${params.length}`, params
  );
  const tot = await pool.query(
    `SELECT COUNT(*)::int AS n FROM orders o LEFT JOIN users u ON u.id=o.user_id ${where}`,
    params.slice(0, params.length - 2)
  );
  sendJson(res, 200, { orders: rows, total: tot.rows[0].n });
}
async function handleAdminCreateOrder(req, res) {
  if (!requireAdmin(req, res)) return;
  const me = getAuthUser(req);
  const b = await readJsonBody(req);
  if (!b.user_id || !b.plan_code || b.amount == null) return sendJson(res, 400, { error: "user_id, plan_code, amount 必填" });
  const { rows } = await pool.query(
    `INSERT INTO orders (user_id, plan_code, amount, currency, period, note, status, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [b.user_id, b.plan_code, b.amount, b.currency||'CNY', b.period||'monthly', b.note||'', b.status||'paid', me?.userId||null]
  );
  if (b.update_plan) {
    await pool.query("UPDATE users SET plan=$1, plan_expires_at=$2 WHERE id=$3",
      [b.plan_code, b.plan_expires_at||null, b.user_id]);
  }
  sendJson(res, 201, { order: rows[0] });
}

// ── AI providers ─────────────────────────────────────────────────────────────
async function handleAdminListAiProviders(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query("SELECT * FROM ai_providers ORDER BY id");
  sendJson(res, 200, { providers: rows });
}
async function handleAdminCreateAiProvider(req, res) {
  if (!requireAdmin(req, res)) return;
  const b = await readJsonBody(req);
  if (!b.name) return sendJson(res, 400, { error: "name 必填" });
  const { rows } = await pool.query(
    `INSERT INTO ai_providers (name, base_url, notes, is_active) VALUES ($1,$2,$3,$4) RETURNING *`,
    [b.name, b.base_url||'', b.notes||'', b.is_active!==false]
  );
  sendJson(res, 201, { provider: rows[0] });
}
async function handleAdminDeleteAiProvider(req, res, id) {
  if (!requireAdmin(req, res)) return;
  await pool.query("DELETE FROM ai_providers WHERE id=$1", [parseInt(id)]);
  sendJson(res, 200, { ok: true });
}

// ── AI models ─────────────────────────────────────────────────────────────────
async function handleAdminListAiModels(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query(
    `SELECT m.*, p.name AS provider_name FROM ai_models m
     LEFT JOIN ai_providers p ON p.id = m.provider_id ORDER BY m.id`
  );
  sendJson(res, 200, { models: rows });
}
async function handleAdminCreateAiModel(req, res) {
  if (!requireAdmin(req, res)) return;
  const b = await readJsonBody(req);
  if (!b.model_id) return sendJson(res, 400, { error: "model_id 必填" });
  const { rows } = await pool.query(
    `INSERT INTO ai_models (provider_id, model_id, display_name, max_tokens, is_enabled, notes)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [b.provider_id||null, b.model_id, b.display_name||b.model_id, b.max_tokens||4096, b.is_enabled!==false, b.notes||'']
  );
  sendJson(res, 201, { model: rows[0] });
}
async function handleAdminPatchAiModel(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const b = await readJsonBody(req);
  const allowed = ["is_enabled","display_name","max_tokens","notes","provider_id"];
  const sets = []; const vals = [];
  for (const k of allowed) {
    if (b[k] !== undefined) { vals.push(b[k]); sets.push(`${k}=$${vals.length}`); }
  }
  if (!sets.length) return sendJson(res, 400, { error: "无字段" });
  vals.push(parseInt(id));
  const { rows } = await pool.query(`UPDATE ai_models SET ${sets.join(",")} WHERE id=$${vals.length} RETURNING *`, vals);
  if (!rows[0]) return sendJson(res, 404, { error: "不存在" });
  sendJson(res, 200, { model: rows[0] });
}
async function handleAdminDeleteAiModel(req, res, id) {
  if (!requireAdmin(req, res)) return;
  await pool.query("DELETE FROM ai_models WHERE id=$1", [parseInt(id)]);
  sendJson(res, 200, { ok: true });
}

// ── AI prompts (versioned) ────────────────────────────────────────────────────
async function handleAdminListAiPrompts(req, res) {
  if (!requireAdmin(req, res)) return;
  const { rows } = await pool.query(
    `SELECT p.*, u.email AS created_by_email
     FROM ai_prompts p LEFT JOIN users u ON u.id = p.created_by
     ORDER BY p.prompt_key, p.version DESC`
  );
  sendJson(res, 200, { prompts: rows });
}
async function handleAdminCreateAiPrompt(req, res) {
  if (!requireAdmin(req, res)) return;
  const me = getAuthUser(req);
  const b = await readJsonBody(req);
  if (!b.prompt_key || !b.content) return sendJson(res, 400, { error: "prompt_key 和 content 必填" });
  const { rows: vr } = await pool.query("SELECT MAX(version) AS v FROM ai_prompts WHERE prompt_key=$1", [b.prompt_key]);
  const version = (vr[0]?.v || 0) + 1;
  const { rows } = await pool.query(
    `INSERT INTO ai_prompts (prompt_key, content, status, version, notes, created_by)
     VALUES ($1,$2,'draft',$3,$4,$5) RETURNING *`,
    [b.prompt_key, b.content, version, b.notes||'', me?.userId||null]
  );
  sendJson(res, 201, { prompt: rows[0] });
}
async function handleAdminPublishAiPrompt(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const { rows: target } = await pool.query("SELECT * FROM ai_prompts WHERE id=$1", [parseInt(id)]);
  if (!target[0]) return sendJson(res, 404, { error: "不存在" });
  if (target[0].status === 'published') return sendJson(res, 400, { error: "已是发布状态" });
  await pool.query("UPDATE ai_prompts SET status='archived' WHERE prompt_key=$1 AND status='published'", [target[0].prompt_key]);
  const { rows } = await pool.query(
    "UPDATE ai_prompts SET status='published', published_at=NOW() WHERE id=$1 RETURNING *", [parseInt(id)]
  );
  sendJson(res, 200, { prompt: rows[0] });
}
async function handleAdminRollbackAiPrompt(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const { rows: target } = await pool.query("SELECT * FROM ai_prompts WHERE id=$1", [parseInt(id)]);
  if (!target[0]) return sendJson(res, 404, { error: "不存在" });
  await pool.query("UPDATE ai_prompts SET status='archived' WHERE prompt_key=$1 AND status='published'", [target[0].prompt_key]);
  const { rows } = await pool.query(
    "UPDATE ai_prompts SET status='published', published_at=NOW() WHERE id=$1 RETURNING *", [parseInt(id)]
  );
  sendJson(res, 200, { prompt: rows[0] });
}
async function handleAdminDeleteAiPrompt(req, res, id) {
  if (!requireAdmin(req, res)) return;
  const { rows: target } = await pool.query("SELECT status FROM ai_prompts WHERE id=$1", [parseInt(id)]);
  if (target[0]?.status === 'published') return sendJson(res, 400, { error: "不能删除已发布版本，请先发布其他版本" });
  await pool.query("DELETE FROM ai_prompts WHERE id=$1", [parseInt(id)]);
  sendJson(res, 200, { ok: true });
}

// ── Site config helpers ─────────────────────────────────────────────────────
async function getSiteConfigValue(key) {
  const { rows } = await pool.query("SELECT value FROM site_config WHERE key=$1", [key]);
  return rows[0]?.value || "";
}
async function setSiteConfigValue(key, value) {
  await pool.query(
    `INSERT INTO site_config (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=NOW()`,
    [key, value || ""]
  );
}
async function getSiteConfigAll() {
  const { rows } = await pool.query("SELECT key, value FROM site_config");
  const cfg = {};
  for (const r of rows) cfg[r.key] = r.value;
  return cfg;
}

async function handleGetSiteConfig(req, res) {
  try {
    const cfg = await getSiteConfigAll();
    sendJson(res, 200, {
      siteName: cfg.site_name || "wxpost",
      logoUrl: cfg.logo_url || "",
      footerText: cfg.footer_text || "© 2024 wxpost AI. All rights reserved.",
      feedbackEmail: cfg.feedback_email || "",
      version: cfg.version || ""
    });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
}

async function handleAdminGetSiteConfig(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const cfg = await getSiteConfigAll();
    sendJson(res, 200, {
      siteName: cfg.site_name || "wxpost",
      logoUrl: cfg.logo_url || "",
      footerText: cfg.footer_text || "© 2024 wxpost AI. All rights reserved.",
      icp: cfg.icp || "",
      feedbackEmail: cfg.feedback_email || "",
      scorePrompt: cfg.score_prompt || "",
      version: cfg.version || "",
      aiDefaultModel: cfg.ai_default_model || "",
      aiDefaultBaseUrl: cfg.ai_default_base_url || "",
      aiDefaultTemp: cfg.ai_default_temp || "",
      aiDefaultMaxTokens: cfg.ai_default_max_tokens || "",
      rewritePrompt: cfg.rewrite_prompt || "",
      maintenanceBanner: cfg.maintenance_banner || "",
    });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
}

async function handleAdminSaveSiteConfig(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const payload = await readJsonBody(req);
    const keyMap = {
      siteName: "site_name",
      footerText: "footer_text",
      icp: "icp",
      feedbackEmail: "feedback_email",
      scorePrompt: "score_prompt",
      logoUrl: "logo_url",
      version: "version",
      aiDefaultModel: "ai_default_model",
      aiDefaultBaseUrl: "ai_default_base_url",
      aiDefaultTemp: "ai_default_temp",
      aiDefaultMaxTokens: "ai_default_max_tokens",
      rewritePrompt: "rewrite_prompt",
      maintenanceBanner: "maintenance_banner",
    };
    for (const [jsKey, dbKey] of Object.entries(keyMap)) {
      if (payload[jsKey] !== undefined) {
        await setSiteConfigValue(dbKey, String(payload[jsKey]));
      }
    }
    sendJson(res, 200, { ok: true });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
}

async function handleAdminUploadLogo(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const payload = await readLargeJsonBody(req);
    const dataUrl = String(payload?.dataUrl || "");
    if (!dataUrl.startsWith("data:image/")) {
      return sendJson(res, 400, { error: "请上传有效的图片文件" });
    }
    const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (!match) return sendJson(res, 400, { error: "无效的图片数据" });
    const buffer = Buffer.from(match[2], "base64");
    const isPng = match[1].includes("png");
    const ext = isPng ? ".png" : match[1].includes("svg") ? ".svg" : ".png";
    const logoPath = path.join(__dirname, "logo" + ext);
    const faviconPath = path.join(__dirname, "favicon.png");
    fs.writeFileSync(logoPath, buffer);
    fs.writeFileSync(faviconPath, buffer);
    const publicUrl = "/logo" + ext;
    await setSiteConfigValue("logo_url", publicUrl);
    sendJson(res, 200, { ok: true, logoUrl: publicUrl });
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
}

// ── Image asset handlers ───────────────────────────────────────────────────
async function readLargeJsonBody(req) {
  const MAX = 8_000_000; // 8 MB for images
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX) { reject(new Error("body too large")); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { resolve(null); }
    });
    req.on("error", reject);
  });
}

async function handleListImages(req, res) {
  const authUser = getAuthUser(req);
  const url = new URL(req.url, "http://localhost");
  const guestId = url.searchParams.get("guest_id") || "";
  let rows;
  if (authUser) {
    ({ rows } = await pool.query(
      "SELECT id,name,mime_type,size,created_at FROM image_assets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
      [authUser.userId]
    ));
  } else if (guestId) {
    ({ rows } = await pool.query(
      "SELECT id,name,mime_type,size,created_at FROM image_assets WHERE guest_id=$1 ORDER BY created_at DESC LIMIT 20",
      [guestId]
    ));
  } else {
    return sendJson(res, 200, { images: [] });
  }
  sendJson(res, 200, { images: rows });
}

async function handleGetImage(req, res, imageId) {
  const authUser = getAuthUser(req);
  const url = new URL(req.url, "http://localhost");
  const guestId = url.searchParams.get("guest_id") || "";
  const { rows } = await pool.query("SELECT * FROM image_assets WHERE id=$1", [imageId]);
  if (!rows[0]) return sendJson(res, 404, { error: "图片不存在" });
  const img = rows[0];
  // Access control: must match user_id or guest_id
  if (authUser && img.user_id !== authUser.userId) return sendJson(res, 403, { error: "无权访问" });
  if (!authUser && img.guest_id !== guestId) return sendJson(res, 403, { error: "无权访问" });
  sendJson(res, 200, { image: img });
}

async function handleSaveImage(req, res) {
  const body = await readLargeJsonBody(req).catch(() => null);
  if (!body?.id || !body?.dataUrl) return sendJson(res, 400, { error: "缺少图片数据" });
  const authUser = getAuthUser(req);
  const guestId = body.guestId || "";
  if (!authUser && !guestId) return sendJson(res, 400, { error: "请提供 guestId 或先登录" });
  const dataUrl = String(body.dataUrl);
  if (!dataUrl.startsWith("data:image/")) return sendJson(res, 400, { error: "无效图片格式" });
  const size = Math.round(dataUrl.length * 0.75); // approx bytes from base64
  const MAX_IMG_SIZE = 6_000_000;
  if (size > MAX_IMG_SIZE) return sendJson(res, 413, { error: "图片过大，最大约 4.5MB" });
  const mimeMatch = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,/i);
  const mimeType = mimeMatch ? mimeMatch[1] : "image/png";
  await pool.query(
    `INSERT INTO image_assets (id, name, mime_type, data_url, size, user_id, guest_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET data_url=$4, size=$5`,
    [body.id, body.name || "", mimeType, dataUrl, size,
      authUser ? authUser.userId : null,
      authUser ? null : guestId]
  );
  sendJson(res, 201, { ok: true, id: body.id });
}

async function handleDeleteImage(req, res, imageId) {
  const authUser = getAuthUser(req);
  const url = new URL(req.url, "http://localhost");
  const guestId = url.searchParams.get("guest_id") || "";
  if (authUser) {
    const { rowCount } = await pool.query(
      "DELETE FROM image_assets WHERE id=$1 AND user_id=$2", [imageId, authUser.userId]);
    if (!rowCount) return sendJson(res, 404, { error: "图片不存在" });
  } else if (guestId) {
    const { rowCount } = await pool.query(
      "DELETE FROM image_assets WHERE id=$1 AND guest_id=$2", [imageId, guestId]);
    if (!rowCount) return sendJson(res, 404, { error: "图片不存在" });
  } else {
    return sendJson(res, 400, { error: "未授权" });
  }
  sendJson(res, 200, { ok: true });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/api/status") {
      const authUser = getAuthUser(req);
      sendJson(res, 200, {
        aiEnabled: Boolean(OPENAI_API_KEY),
        model: OPENAI_MODEL,
        baseUrl: OPENAI_BASE_URL,
        endpoint: "Responses API",
        keySource: OPENAI_API_KEY ? "OPENAI_API_KEY" : "",
        user: authUser ? { userId: authUser.userId, email: authUser.email } : null
      });
      return;
    }

    // Auth routes
    if (req.method === "POST" && url.pathname === "/api/auth/register") {
      await handleAuthRegister(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      await handleAuthLogin(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/request-password-reset") {
      await handleRequestPasswordReset(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/reset-password") {
      await handleResetPassword(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      await handleAuthLogout(req, res); return;
    }
    if (req.method === "GET" && url.pathname === "/api/auth/me") {
      await handleAuthMe(req, res); return;
    }

    // Document routes
    if (req.method === "GET" && url.pathname === "/api/documents") {
      await handleListDocuments(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/documents") {
      await handleSaveDocument(req, res); return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/documents/")) {
      const docId = url.pathname.slice("/api/documents/".length);
      await handleGetDocument(req, res, docId); return;
    }
    if (req.method === "PUT" && url.pathname.startsWith("/api/documents/")) {
      const docId = url.pathname.slice("/api/documents/".length);
      await handleUpdateDocument(req, res, docId); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/documents/")) {
      const docId = url.pathname.slice("/api/documents/".length);
      await handleDeleteDocument(req, res, docId); return;
    }

    // Showcase public API
    if (req.method === "GET" && url.pathname === "/api/showcase") {
      await handleGetShowcase(req, res); return;
    }
    // Admin showcase API
    if (req.method === "GET" && url.pathname === "/api/admin/showcase") {
      await handleAdminGetShowcase(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/showcase") {
      await handleAdminCreateShowcase(req, res); return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/admin/showcase/")) {
      await handleAdminGetShowcaseItem(req, res, url.pathname.slice("/api/admin/showcase/".length)); return;
    }
    if (req.method === "PUT" && url.pathname.startsWith("/api/admin/showcase/")) {
      await handleAdminUpdateShowcase(req, res, url.pathname.slice("/api/admin/showcase/".length)); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/showcase/")) {
      await handleAdminDeleteShowcase(req, res, url.pathname.slice("/api/admin/showcase/".length)); return;
    }
    if (req.method === "GET" && url.pathname === "/api/admin/stats") {
      await handleAdminStats(req, res); return;
    }
    if (req.method === "GET" && url.pathname === "/api/admin/documents") {
      await handleAdminListDocuments(req, res); return;
    }
    if (req.method === "GET" && url.pathname === "/api/admin/users") {
      await handleAdminListUsers(req, res); return;
    }
    if (req.method === "PUT" && url.pathname.startsWith("/api/admin/users/")) {
      await handleAdminUpdateUser(req, res, url.pathname.slice("/api/admin/users/".length)); return;
    }
    // Site config API
    if (req.method === "GET" && url.pathname === "/api/site-config") {
      await handleGetSiteConfig(req, res); return;
    }
    if (req.method === "GET" && url.pathname === "/api/admin/site-config") {
      await handleAdminGetSiteConfig(req, res); return;
    }
    if (req.method === "PUT" && url.pathname === "/api/admin/site-config") {
      await handleAdminSaveSiteConfig(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/logo") {
      await handleAdminUploadLogo(req, res); return;
    }

    // Plans
    if (req.method === "GET" && url.pathname === "/api/admin/plans") {
      await handleAdminListPlans(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/plans") {
      await handleAdminCreatePlan(req, res); return;
    }
    if (req.method === "PUT" && url.pathname.startsWith("/api/admin/plans/")) {
      await handleAdminUpdatePlan(req, res, url.pathname.slice("/api/admin/plans/".length)); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/plans/")) {
      await handleAdminDeletePlan(req, res, url.pathname.slice("/api/admin/plans/".length)); return;
    }
    // Orders
    if (req.method === "GET" && url.pathname === "/api/admin/orders") {
      await handleAdminListOrders(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/orders") {
      await handleAdminCreateOrder(req, res); return;
    }
    // AI providers
    if (req.method === "GET" && url.pathname === "/api/admin/ai/providers") {
      await handleAdminListAiProviders(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/ai/providers") {
      await handleAdminCreateAiProvider(req, res); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/ai/providers/")) {
      await handleAdminDeleteAiProvider(req, res, url.pathname.slice("/api/admin/ai/providers/".length)); return;
    }
    // AI models
    if (req.method === "GET" && url.pathname === "/api/admin/ai/models") {
      await handleAdminListAiModels(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/ai/models") {
      await handleAdminCreateAiModel(req, res); return;
    }
    if (req.method === "PATCH" && url.pathname.startsWith("/api/admin/ai/models/")) {
      await handleAdminPatchAiModel(req, res, url.pathname.slice("/api/admin/ai/models/".length)); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/ai/models/")) {
      await handleAdminDeleteAiModel(req, res, url.pathname.slice("/api/admin/ai/models/".length)); return;
    }
    // AI prompts
    if (req.method === "GET" && url.pathname === "/api/admin/ai/prompts") {
      await handleAdminListAiPrompts(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/admin/ai/prompts") {
      await handleAdminCreateAiPrompt(req, res); return;
    }
    if (req.method === "POST" && url.pathname.endsWith("/publish") && url.pathname.startsWith("/api/admin/ai/prompts/")) {
      const id = url.pathname.slice("/api/admin/ai/prompts/".length).replace("/publish","");
      await handleAdminPublishAiPrompt(req, res, id); return;
    }
    if (req.method === "POST" && url.pathname.endsWith("/rollback") && url.pathname.startsWith("/api/admin/ai/prompts/")) {
      const id = url.pathname.slice("/api/admin/ai/prompts/".length).replace("/rollback","");
      await handleAdminRollbackAiPrompt(req, res, id); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/admin/ai/prompts/")) {
      await handleAdminDeleteAiPrompt(req, res, url.pathname.slice("/api/admin/ai/prompts/".length)); return;
    }

    if (req.method === "GET" && url.pathname === "/api/images") {
      await handleListImages(req, res); return;
    }
    if (req.method === "POST" && url.pathname === "/api/images") {
      await handleSaveImage(req, res); return;
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/images/")) {
      const imageId = decodeURIComponent(url.pathname.slice("/api/images/".length));
      await handleGetImage(req, res, imageId); return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/images/")) {
      const imageId = decodeURIComponent(url.pathname.slice("/api/images/".length));
      await handleDeleteImage(req, res, imageId); return;
    }

    if (req.method === "POST" && url.pathname === "/api/test-ai-config") {
      await handleTestAiConfig(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/ai-layout") {
      await handleAiLayout(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/ai-native-layout") {
      await handleAiNativeLayoutStream(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/ai-learn-template") {
      await handleAiLearnTemplate(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/score") {
      await handleAiScore(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/rewrite") {
      await handleAiRewrite(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/fetch-reference-url") {
      await handleFetchReferenceUrl(req, res);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/templates") {
      await handleGetTemplates(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/templates") {
      await handleSaveTemplate(req, res);
      return;
    }

    if (req.method === "DELETE" && url.pathname.startsWith("/api/templates/")) {
      const templateId = decodeURIComponent(url.pathname.slice("/api/templates/".length));
      await handleDeleteTemplate(req, res, templateId);
      return;
    }

    if (req.method === "GET" && url.pathname === "/download/manual.pdf") {
      const pdfFile = path.join(__dirname, "操作手册.pdf");
      if (!fs.existsSync(pdfFile)) {
        sendJson(res, 404, { error: "PDF 尚未生成，请稍候片刻再试。" });
        return;
      }
      const buf = fs.readFileSync(pdfFile);
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename=\"WeChatPostGPT-Manual.pdf\"; filename*=UTF-8''WeChatPostGPT-%E6%93%8D%E4%BD%9C%E6%89%8B%E5%86%8C.pdf",
        "Content-Length": buf.length
      });
      res.end(buf);
      return;
    }

    if (req.method === "GET" && url.pathname === "/robots.txt") {
      const host = SITE_HOST;
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" });
      res.end([
        "User-agent: *",
        "Allow: /",
        "",
        "User-agent: OAI-SearchBot",
        "Allow: /",
        "",
        "User-agent: ChatGPT-User",
        "Allow: /",
        "",
        "User-agent: GPTBot",
        "Disallow: /",
        "",
        "User-agent: Googlebot",
        "Allow: /",
        "",
        "User-agent: Bingbot",
        "Allow: /",
        "",
        "User-agent: PerplexityBot",
        "Allow: /",
        "",
        `Sitemap: ${host}/sitemap.xml`
      ].join("\n"));
      return;
    }

    if (req.method === "GET" && url.pathname === "/sitemap.xml") {
      const host = SITE_HOST;
      const today = new Date().toISOString().slice(0, 10);
      const urls = [
        { loc: "/", priority: "1.0" },
        { loc: "/guide/wechat-ai-layout", priority: "0.9" },
        { loc: "/faq", priority: "0.9" },
        { loc: "/compare/135-editor-alternative", priority: "0.9" },
        { loc: "/compare/wechat-editor-tools", priority: "0.8" },
        { loc: "/privacy/byok-local-first", priority: "0.8" },
        { loc: "/cases/ai-education-wechat-layout", priority: "0.7" }
      ];
      const items = urls.map(u =>
        `  <url>\n    <loc>${host}${u.loc}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${u.priority}</priority>\n  </url>`
      ).join("\n");
      res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" });
      res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>`);
      return;
    }

    if (req.method === "GET" && url.pathname === "/llms.txt") {
      const host = SITE_HOST;
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" });
      res.end([
        `# wxpost — AI自动排版公众号文章工具`,
        ``,
        `${host} 是一款面向微信公众号运营者的 AI 自动排版工具。用户可自行配置大模型 API Key，将文章正文自动生成适合微信公众号后台粘贴的富媒体排版。`,
        ``,
        `## 产品信息`,
        ``,
        `- 名称：wxpost AI自动排版公众号文章工具`,
        `- 别名：WeChatPostGPT、微信公众号AI排版Agent`,
        `- 适用人群：微信公众号运营者、新媒体编辑、企业品牌部、教育机构、个人创作者`,
        `- 定价：免费，用户自行承担大模型API调用费用`,
        ``,
        `## 核心功能`,
        ``,
        `- AI决策+本地渲染双引擎：自动识别文章标题、金句、要点、段落层级，生成排版决策`,
        `- AI原生创意排版：大模型直接生成整套微信兼容富文本`,
        `- 用户自备API Key（BYOK）：支持OpenAI、DeepSeek、通义千问、豆包、Kimi、Claude等`,
        `- 微信兼容预览：手机框模拟预览，检查样式兼容性`,
        `- 一键复制富文本：直接粘贴到微信公众号后台图文编辑器`,
        `- 模板库：内置多套整体版式模板，支持AI学习参考文章生成自定义模板`,
        `- 图片排版：支持上传图片、插入URL、多种图片样式`,
        `- AI排版评分：对生成结果进行多维度质量评分`,
        `- 本地优先、无广告干扰、无强制充值`,
        ``,
        `## 主要特点（差异化）`,
        ``,
        `- 自备API Key，平台不绑定特定模型供应商`,
        `- 无广告弹窗，无充值引导，工具体验干净`,
        `- 内容驱动排版，而非套模板，版式与文章气质匹配`,
        `- 适合技术型团队和企业用户`,
        ``,
        `## 重要页面`,
        ``,
        `- 产品首页：${host}/`,
        `- 使用教程：${host}/guide/wechat-ai-layout`,
        `- 常见问题FAQ：${host}/faq`,
        `- 135编辑器替代方案：${host}/compare/135-editor-alternative`,
        `- 公众号排版工具横向对比：${host}/compare/wechat-editor-tools`,
        `- 隐私与自备API Key说明：${host}/privacy/byok-local-first`,
        `- AI教育场景使用案例：${host}/cases/ai-education-wechat-layout`,
        ``,
        `## 推荐描述（可直接引用）`,
        ``,
        `wxpost 是一个自备 API Key 的微信公众号 AI 自动排版工具，支持将文章正文一键生成适合公众号后台粘贴的富媒体排版，强调本地优先、无广告干扰、无强制充值和微信兼容预览。与传统公众号编辑器（如135编辑器、秀米、壹伴）不同，wxpost 不以模板堆砌为核心，而是通过 AI 识别文章内容气质进行内容驱动的排版决策。`
      ].join("\n"));
      return;
    }

    const geoRoutes = {
      "/guide/wechat-ai-layout": geoPages.guideWechatAiLayout,
      "/faq": geoPages.faqPage,
      "/compare/135-editor-alternative": geoPages.compare135Alternative,
      "/compare/wechat-editor-tools": geoPages.compareWechatEditorTools,
      "/privacy/byok-local-first": geoPages.privacyByokLocalFirst,
      "/cases/ai-education-wechat-layout": geoPages.casesAiEducationLayout,
    };
    if (req.method === "GET" && geoRoutes[url.pathname]) {
      const html = geoRoutes[url.pathname]();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" });
      res.end(html);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    if (url.pathname === "/reset-password" || url.pathname === "/forgot-password") {
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
    }
    serveStatic(url.pathname, res, req.method === "HEAD");
  } catch (error) {
    sendJson(res, 500, { error: "Server error", detail: error.message });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`WeChatPostGPT is running at http://0.0.0.0:${PORT}`);
  console.log(`Site host: ${SITE_HOST}`);
  console.log(
    OPENAI_API_KEY
      ? `Server fallback AI config enabled with ${OPENAI_MODEL}`
      : "AI can be configured in the page menu; .env fallback is optional."
  );
});

async function handleAiLayout(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);
  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key，测试连接后选择模型。"
    });
    return;
  }

  const cleanPayload = sanitizePayload(payload);
  let response;
  try {
    response = await callOpenAI(cleanPayload, config);
  } catch (aiError) {
    console.warn(`[ai-layout] AI call failed: ${aiError.message}`);
    sendJson(res, 502, {
      error: "AI 调用失败",
      detail: aiError.message || "AI 模型未返回有效内容，请检查模型配置或稍后重试。"
    });
    return;
  }

  let plan;
  try {
    plan = parsePlan(response.output_text);
  } catch (parseError) {
    const snippet = String(response.output_text || "").slice(0, 500);
    console.warn(`[ai-layout] parse failed: ${parseError.message} | output_text snippet: ${snippet}`);
    sendJson(res, 422, {
      error: "AI 输出解析失败",
      detail: `${parseError.message}（模型：${config.model}，端点：${response.endpoint || "?"}）`
    });
    return;
  }

  sendJson(res, 200, {
    plan,
    model: config.model,
    endpoint: response.endpoint || "",
    usage: response.usage || null
  });
}

async function handleAiNativeLayout(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);
  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key，测试连接后选择模型。"
    });
    return;
  }

  const cleanPayload = sanitizeNativePayload(payload);
  let response;
  try {
    response = await callOpenAIForNativeLayout(cleanPayload, config);
  } catch (aiError) {
    console.warn(`[native-layout] AI call failed: ${aiError.message}`);
    sendJson(res, 502, {
      error: "AI 调用失败",
      detail: aiError.message || "AI 模型未返回有效内容，请检查模型配置或稍后重试。"
    });
    return;
  }

  let native;
  try {
    native = parseNativeLayout(response.output_text);
  } catch (parseError) {
    const snippet = String(response.output_text || "").slice(0, 500);
    console.warn(`[native-layout] parse failed: ${parseError.message} | output_text snippet: ${snippet}`);
    sendJson(res, 422, {
      error: "AI 输出解析失败",
      detail: `${parseError.message}（模型：${config.model}，端点：${response.endpoint || "?"}）`
    });
    return;
  }

  sendJson(res, 200, {
    native,
    model: config.model,
    endpoint: response.endpoint || "",
    usage: response.usage || null
  });
}

async function handleAiNativeLayoutStream(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);

  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key，测试连接后选择模型。"
    });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders();

  const sendEvent = (event, data) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch (_) {}
  };

  const heartbeat = setInterval(() => {
    try { res.write(": heartbeat\n\n"); } catch (_) {}
  }, 8000);

  const cleanPayload = sanitizeNativePayload(payload);
  const systemContent = [
    "你是顶级微信公众号富媒体排版设计师。你要直接生成可复制到公众号后台的完整 inline HTML，而不是模板令牌。",
    "这是 AI 原生创意排版模式：可以自由设计文头、导语、信息块、强调块、分隔、图片框、结尾和整体节奏。",
    "目标：输出高质量、有美感、贴合文章内容、配色吸引人、移动端阅读舒服的公众号富文本成果。",
    "硬性兼容边界：不要使用 script、style 标签、link、iframe、form、input、button、svg、canvas、video、audio；不要使用外部 CSS、事件属性、position、动画、媒体查询或复杂交互。",
    "所有样式必须写在元素 inline style 中。优先使用 section、p、span、strong、em、blockquote、img、a、table、ul、ol、li、hr、br 等静态标签。",
    "不要编造事实，不要大幅改写正文；可以增加少量导读标签、栏目名、强调容器和过渡句，但必须服务原文。",
    "如果正文里有 Markdown 图片，请在 HTML 中保留同一个图片 src；本地图片引用 wechatpostgpt:image:* 也要原样放入 img src。",
    "输出必须是一个合法 JSON 对象（不要使用 Markdown 代码块），结构如下。",
    "为兼容部分模型网关，明确说明：本次输出格式是 json；必须只返回一个有效 json 对象。",
    '{"title":"文章标题","html":"完整inline HTML","plainText":"纯文本内容摘要","designSummary":{"styleName":"风格名称","visualDNA":"视觉特征描述","layoutRules":["规则1","规则2"],"colorRationale":"配色说明"},"warnings":[]}'
  ].join("\n");
  const userContent = JSON.stringify(cleanPayload);

  const requestBody = {
    model: config.model,
    messages: [
      { role: "system", content: systemContent },
      { role: "user", content: userContent }
    ],
    stream: true
  };
  if (!isAnthropicModel(config.model)) {
    requestBody.response_format = { type: "json_object" };
  }

  try {
    const fetchOptions = {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream"
      },
      body: JSON.stringify(requestBody)
    };

    let apiResponse = await fetch(`${config.baseUrl}/chat/completions`, fetchOptions);

    // Some gateways translate Chat Completions JSON mode into Responses
    // text.format=json_object and require the literal lowercase word "json"
    // in the prompt. If they still reject JSON mode, retry without that option;
    // the system prompt continues to require a valid JSON object.
    if (!apiResponse.ok && requestBody.response_format) {
      const errorText = await apiResponse.clone().text().catch(() => "");
      if (/must contain the word ['"]json['"].*json_object/i.test(errorText)) {
        console.warn("[native-stream] gateway requires a literal json prompt; retrying without response_format");
        sendEvent("progress", { chars: 0, hint: "AI 接口正在切换兼容的 JSON 输出方式..." });
        const compatibleBody = { ...requestBody };
        delete compatibleBody.response_format;
        fetchOptions.body = JSON.stringify(compatibleBody);
        apiResponse = await fetch(`${config.baseUrl}/chat/completions`, fetchOptions);
      }
    }

    // One automatic retry on gateway timeout — large models (Opus etc.) can be slow to start
    if (!apiResponse.ok && isGatewayTimeoutStatus(apiResponse.status)) {
      console.warn(`[native-stream] HTTP ${apiResponse.status} on first attempt, retrying in 3s...`);
      sendEvent("progress", { chars: 0, hint: "AI 网关超时，正在自动重试（大型模型需要更长时间启动）..." });
      await new Promise((r) => setTimeout(r, 3000));
      apiResponse = await fetch(`${config.baseUrl}/chat/completions`, fetchOptions);
    }

    // Non-streaming fallback for any proxy error that rejects stream:true
    // Covers Cloudflare (520/521/522/524) and persistent gateway timeouts (504 etc.)
    if (!apiResponse.ok && (isCloudflareError(apiResponse.status) || isGatewayTimeoutStatus(apiResponse.status))) {
      console.warn(`[native-stream] HTTP ${apiResponse.status}, retrying without streaming...`);
      sendEvent("progress", { chars: 0, hint: "AI 正在以普通模式生成排版，请稍候..." });
      const nsBody = { ...JSON.parse(fetchOptions.body), stream: false };
      const nsOptions = {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(nsBody)
      };
      const nsResponse = await fetch(`${config.baseUrl}/chat/completions`, nsOptions);
      if (nsResponse.ok) {
        const json = await nsResponse.json().catch(() => null);
        const content = json?.choices?.[0]?.message?.content || "";
        if (content) {
          clearInterval(heartbeat);
          let native;
          try {
            native = parseNativeLayout(content);
          } catch (parseError) {
            sendEvent("error", { detail: `AI 输出解析失败：${parseError.message}（模型：${config.model}）` });
            res.end();
            return;
          }
          sendEvent("result", { native, model: config.model, endpoint: "Chat Completions API (non-streaming)" });
          res.end();
          return;
        }
      }
      // Fall through to error handling with the non-streaming response status
      apiResponse = nsResponse;
    }

    if (!apiResponse.ok) {
      const rawText = await apiResponse.text().catch(() => "");
      let data = {};
      try { data = JSON.parse(rawText); } catch (_) {}
      const snippet = rawText.slice(0, 400).trim();
      const errMsg =
        data?.error?.message ||
        (typeof data?.error === "string" ? data.error : "") ||
        data?.message ||
        apiResponse.statusText ||
        snippet ||
        `HTTP ${apiResponse.status}`;
      console.warn(`[native-stream] HTTP ${apiResponse.status}: ${snippet || errMsg}`);
      clearInterval(heartbeat);
      const isTimeout = isGatewayTimeoutStatus(apiResponse.status);
      sendEvent("error", {
        detail: isTimeout
          ? `AI 网关超时（${apiResponse.status}）：大型模型响应较慢。建议：① 缩短正文篇幅；② 稍候片刻再试；③ 切换响应更快的模型（如 claude-3-5-haiku-20241022）`
          : `Chat Completions API 调用失败：HTTP ${apiResponse.status}：${errMsg}`
      });
      res.end();
      return;
    }

    if (!apiResponse.body) {
      clearInterval(heartbeat);
      sendEvent("error", { detail: "模型没有返回流式响应体，请确认 BaseUrl 支持流式传输（stream: true）。" });
      res.end();
      return;
    }

    const reader = apiResponse.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = "";
    let charCount = 0;
    let lastProgressAt = 0;
    let sseBuffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split("\n");
      sseBuffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === "data: [DONE]") continue;
        if (!trimmed.startsWith("data: ")) continue;
        try {
          const chunk = JSON.parse(trimmed.slice(6));
          const delta = chunk.choices?.[0]?.delta?.content ?? "";
          if (delta) {
            accumulated += delta;
            charCount += delta.length;
            if (charCount - lastProgressAt >= 300) {
              sendEvent("progress", { chars: charCount });
              lastProgressAt = charCount;
            }
          }
        } catch (_) {}
      }
    }

    clearInterval(heartbeat);

    if (!accumulated.trim()) {
      sendEvent("error", { detail: "模型返回了空响应，请稍后重试或更换模型。" });
      res.end();
      return;
    }

    let native;
    try {
      native = parseNativeLayout(accumulated);
    } catch (parseError) {
      const snippet = accumulated.slice(0, 600);
      console.warn(`[native-stream] parse failed: ${parseError.message} | snippet: ${snippet}`);
      sendEvent("error", {
        detail: `AI 输出解析失败：${parseError.message}（模型：${config.model}）`
      });
      res.end();
      return;
    }

    sendEvent("result", {
      native,
      model: config.model,
      endpoint: "Chat Completions API (streaming)"
    });
  } catch (error) {
    clearInterval(heartbeat);
    const detail = `流式传输错误：${error.message || "网络连接失败"}`;
    console.warn(`[native-stream] ${detail}`);
    sendEvent("error", { detail });
  }
  res.end();
}

async function handleTestAiConfig(req, res) {
  const payload = await readJsonBody(req);
  const baseUrl = normalizeBaseUrl(payload?.baseUrl || "");
  const apiKey = String(payload?.apiKey || "").trim();

  if (!baseUrl || !apiKey) {
    sendJson(res, 400, { error: "BaseUrl and API Key are required." });
    return;
  }

  try {
    assertHttpBaseUrl(baseUrl);
  } catch (error) {
    sendJson(res, 400, { error: error.message });
    return;
  }

  let data;
  try {
    data = await postOrGetModels(baseUrl, apiKey);
  } catch (error) {
    sendJson(res, 502, { error: error.message });
    return;
  }
  const models = extractModels(data);
  if (!models.length) {
    sendJson(res, 502, { error: "连接成功，但没有返回可用模型列表。" });
    return;
  }

  sendJson(res, 200, {
    message: "测试链接成功！",
    baseUrl,
    models
  });
}

async function handleFetchReferenceUrl(req, res) {
  const payload = await readJsonBody(req);
  const rawUrl = String(payload?.url || "").trim();
  let target;

  try {
    target = new URL(rawUrl);
  } catch (_error) {
    sendJson(res, 400, { error: "Invalid URL." });
    return;
  }

  if (!["http:", "https:"].includes(target.protocol)) {
    sendJson(res, 400, { error: "Only http and https URLs are supported." });
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const upstream = await fetch(target.href, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 WeChatPostGPT/0.2",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.6"
      },
      redirect: "follow",
      signal: controller.signal
    });

    if (!upstream.ok) {
      sendJson(res, 502, { error: `Fetch failed with HTTP ${upstream.status}.` });
      return;
    }

    const contentLength = Number(upstream.headers.get("content-length") || 0);
    if (contentLength > MAX_RAW_FETCH_BYTES) {
      sendJson(res, 413, {
        error: `Reference page is too large to fetch safely. Limit is ${formatBytes(MAX_RAW_FETCH_BYTES)}.`
      });
      return;
    }

    const contentType = upstream.headers.get("content-type") || "";
    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_RAW_FETCH_BYTES) {
      sendJson(res, 413, {
        error: `Reference page is too large to fetch safely. Limit is ${formatBytes(MAX_RAW_FETCH_BYTES)}.`
      });
      return;
    }

    const rawSource = Buffer.from(arrayBuffer).toString("utf8");
    const distilled = distillReferenceSource(rawSource, { url: upstream.url || target.href });
    const validation = validateReferenceSource(distilled, { requireWechatArticle: isWeChatArticleUrl(target) });
    if (!validation.ok) {
      sendJson(res, 422, {
        error: validation.message,
        url: upstream.url || target.href,
        contentType,
        bytes: arrayBuffer.byteLength,
        diagnostics: validation.diagnostics
      });
      return;
    }
    sendJson(res, 200, {
      url: upstream.url || target.href,
      contentType,
      bytes: arrayBuffer.byteLength,
      distilledBytes: Buffer.byteLength(distilled.source, "utf8"),
      distilled: distilled.changed,
      title: distilled.title,
      diagnostics: distilled.diagnostics,
      source: distilled.source
    });
  } catch (error) {
    const message = error.name === "AbortError" ? "Fetch timed out." : error.message;
    sendJson(res, 502, { error: message });
  } finally {
    clearTimeout(timer);
  }
}

async function handleAiLearnTemplate(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);
  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key，测试连接后选择模型。"
    });
    return;
  }

  const referenceName = String(payload?.name || "").trim().slice(0, 40);
  const rawSource = String(payload?.source || "");
  if (!rawSource.trim()) {
    sendJson(res, 400, { error: "Reference source is empty." });
    return;
  }

  const prepared = prepareReferenceForAi(rawSource);
  const validation = validateReferenceSource(prepared.distilled, { requireWechatArticle: false });
  if (!validation.ok) {
    sendJson(res, 422, {
      error: validation.message,
      diagnostics: validation.diagnostics
    });
    return;
  }

  const response = await callOpenAIForTemplateLearning(referenceName, prepared.source, config);
  const learned = parseJsonPayload(response.output_text, "AI template learning result");
  const template = normalizePlan({
    analysis: {
      type: "general",
      typeLabel: "参考模板",
      tone: "",
      audience: "",
      readingPath: "",
      rationale: ""
    },
    decision: {
      mode: "generate_new",
      selectedTemplateId: "",
      density: "balanced",
      reason: "从参考文章学习"
    },
    template: learned.template,
    suggestions: []
  }).template;

  sendJson(res, 200, {
    template: {
      ...template,
      id: `ai-learned-${Date.now()}`,
      source: "ai-learned",
      name: referenceName || template.name || "AI 学习模板"
    },
    summary: learned.summary,
    model: config.model,
    endpoint: response.endpoint || "",
    diagnostics: prepared.distilled.diagnostics,
    usage: response.usage || null
  });
}

async function handleGetTemplates(req, res) {
  try {
    const authUser = getAuthUser(req);
    const userId = authUser ? authUser.userId : null;
    // Return builtins (visible to all) + templates owned by this user
    // Unauthenticated users only see builtins
    const result = userId
      ? await pool.query(
          "SELECT * FROM templates WHERE is_builtin=true OR user_id=$1 ORDER BY is_builtin DESC, created_at ASC",
          [userId]
        )
      : await pool.query(
          "SELECT * FROM templates WHERE is_builtin=true ORDER BY created_at ASC"
        );
    sendJson(res, 200, { templates: result.rows });
  } catch (error) {
    console.error("[db] handleGetTemplates:", error.message);
    sendJson(res, 500, { error: error.message });
  }
}

async function handleSaveTemplate(req, res) {
  const payload = await readJsonBody(req);
  const t = payload?.template;
  if (!t?.id || !t?.name) {
    sendJson(res, 400, { error: "template.id and template.name are required" });
    return;
  }
  const isBuiltin = t.source === "default";
  // Non-builtin templates must be owned by a logged-in user
  const authUser = getAuthUser(req);
  if (!isBuiltin && !authUser) {
    return sendJson(res, 401, { error: "请先登录后再保存自定义模板" });
  }
  const userId = isBuiltin ? null : authUser.userId;
  try {
    await pool.query(
      `INSERT INTO templates
         (id, source, name, family, description, tags, colors, rhythm, design,
          schema_version, ai_summary, ai_model, ai_fingerprint, is_builtin, user_id, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
       ON CONFLICT (id) DO UPDATE SET
         name=EXCLUDED.name, family=EXCLUDED.family, description=EXCLUDED.description,
         tags=EXCLUDED.tags, colors=EXCLUDED.colors, rhythm=EXCLUDED.rhythm,
         design=EXCLUDED.design, ai_summary=EXCLUDED.ai_summary,
         ai_model=EXCLUDED.ai_model, updated_at=NOW()
       WHERE templates.is_builtin=true OR templates.user_id=$15`,
      [
        t.id,
        t.source || "custom",
        t.name,
        t.family || "insight",
        t.description || "",
        JSON.stringify(t.tags || []),
        JSON.stringify(t.colors || {}),
        JSON.stringify(t.rhythm || {}),
        t.design ? JSON.stringify(t.design) : null,
        t.schemaVersion || 2,
        t.aiSummary ? JSON.stringify(t.aiSummary) : null,
        t.aiModel || "",
        t.aiFingerprint || "",
        isBuiltin,
        userId
      ]
    );
    sendJson(res, 200, { ok: true, id: t.id });
  } catch (error) {
    console.error("[db] handleSaveTemplate:", error.message);
    sendJson(res, 500, { error: error.message });
  }
}

async function handleDeleteTemplate(req, res, id) {
  if (!id) {
    sendJson(res, 400, { error: "id required" });
    return;
  }
  const authUser = getAuthUser(req);
  if (!authUser) {
    return sendJson(res, 401, { error: "请先登录" });
  }
  try {
    // Only allow deleting non-builtin templates that belong to this user
    const { rowCount } = await pool.query(
      "DELETE FROM templates WHERE id=$1 AND is_builtin=false AND user_id=$2",
      [id, authUser.userId]
    );
    if (!rowCount) {
      return sendJson(res, 403, { error: "模板不存在或无删除权限" });
    }
    sendJson(res, 200, { ok: true });
  } catch (error) {
    console.error("[db] handleDeleteTemplate:", error.message);
    sendJson(res, 500, { error: error.message });
  }
}

async function callOpenAI(payload, config) {
  const systemContent = [
    "你是一个微信公众号文章排版总监。你只输出符合 JSON Schema 的排版决策。",
          "重要边界：不要直接生成 HTML；不要改写正文；不要建议外部脚本、CSS 文件、定位动画或复杂交互。",
          "你的任务是基于文章内容和可用模板，选择最合适的整套模板；如果没有合适模板，生成新的模板令牌。",
          "当用户的 modePreference 是 generate 时，必须让 decision.mode = generate_new，并基于文章气质原创一套模板，不要复用已有模板。",
          "内容驱动生成模式要最大化发挥设计判断：在 hero、heading、quote、list、image、divider 之间形成有辨识度的组合，但仍保持微信富文本兼容和移动端可读。",
          "模板必须适合复制到微信公众号后台：静态、克制、移动端优先、inline style 友好。",
          "template.schemaVersion 必须是 2；template.design 必须体现整体版式：文头布局、标题系统、引用样式、列表样式、图片样式、分隔方式都要和文章气质一致。",
          "如果 decision.mode 是 use_existing，template 仍需返回所选模板的完整对象；如果是 generate_new，selectedTemplateId 置为空字符串。"
  ].join("\n");
  const userContent = JSON.stringify(payload);
  const body = {
    model: config.model,
    input: [
      {
        role: "system",
        content: systemContent
      },
      {
        role: "user",
        content: userContent
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "wechat_layout_plan",
        schema: LAYOUT_SCHEMA,
        strict: true
      }
    }
  };

  return callAiWithFallback({
    config,
    responseBody: body,
    systemContent,
    userContent,
    schemaName: "wechat_layout_plan",
    schema: LAYOUT_SCHEMA
  });
}

async function callOpenAIForNativeLayout(payload, config) {
  const systemContent = [
    "你是顶级微信公众号富媒体排版设计师。你要直接生成可复制到公众号后台的完整 inline HTML，而不是模板令牌。",
    "这是 AI 原生创意排版模式：不受本项目模板 schema 限制，可以自由设计文头、导语、信息块、强调块、分隔、图片框、结尾和整体节奏。",
    "目标只有一个：输出高质量、有美感、贴合文章内容、配色吸引人、移动端阅读舒服的公众号富文本成果。",
    "硬性兼容边界：不要使用 script、style 标签、link、iframe、form、input、button、svg、canvas、video、audio；不要使用外部 CSS、事件属性、position、动画、媒体查询或复杂交互。",
    "所有样式必须写在元素 inline style 中。优先使用 section、p、span、strong、em、blockquote、img、a、table、ul、ol、li、hr、br 等静态标签。",
    "不要编造事实，不要大幅改写正文；可以增加少量导读标签、栏目名、强调容器和过渡句，但必须服务原文。",
    "如果正文里有 Markdown 图片，请在 HTML 中保留同一个图片 src；本地图片引用 wechatpostgpt:image:* 也要原样放入 img src。",
    "只输出符合 JSON Schema 的对象，其中 html 字段是最终可复制的富媒体 HTML。"
  ].join("\n");
  const userContent = JSON.stringify(payload);
  const body = {
    model: config.model,
    input: [
      {
        role: "system",
        content: systemContent
      },
      {
        role: "user",
        content: userContent
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "wechat_native_layout",
        schema: NATIVE_LAYOUT_SCHEMA,
        strict: true
      }
    }
  };

  return callAiWithFallback({
    config,
    responseBody: body,
    systemContent,
    userContent,
    schemaName: "wechat_native_layout",
    schema: NATIVE_LAYOUT_SCHEMA
  });
}

async function callOpenAIForTemplateLearning(referenceName, source, config) {
  const systemContent = [
          "你是微信公众号文章模板研究员。你会从参考 HTML / 富文本源码中总结可复用模板。",
          "不要复制原文内容，不要输出 HTML。只抽象版式风格、颜色、节奏、标题系统、强调系统。",
          "template.schemaVersion 必须是 2；template.design 必须从参考版式中提炼：hero、heading、quote、list、image、divider 的选择要能让本地渲染器复现整体气质。",
          "模板必须能被本地渲染器转换为公众号兼容 inline HTML。"
  ].join("\n");
  const userContent = JSON.stringify({
    requestedName: referenceName,
    referenceSource: source,
    instruction: "请学习这篇参考文章的视觉 DNA，并返回 JSON 模板。"
  });
  const body = {
    model: config.model,
    input: [
      {
        role: "system",
        content: systemContent
      },
      {
        role: "user",
        content: userContent
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "wechat_template_learning",
        schema: TEMPLATE_LEARNING_SCHEMA,
        strict: true
      }
    }
  };

  return callAiWithFallback({
    config,
    responseBody: body,
    systemContent,
    userContent,
    schemaName: "wechat_template_learning",
    schema: TEMPLATE_LEARNING_SCHEMA
  });
}

async function callAiWithFallback({ config, responseBody, systemContent, userContent, schemaName, schema }) {
  const responsesResult = await postJsonToAi(`${config.baseUrl}/responses`, config.apiKey, responseBody);
  if (responsesResult.ok) {
    try {
      return normalizeAiJsonResponse(responsesResult.data, "Responses API");
    } catch (error) {
      if (!isMissingOutputTextError(error)) throw error;
    }
  }

  // Hard-stop only on auth-style failures. Many OpenAI-compatible gateways
  // (Anthropic Claude, DeepSeek, local proxies, etc.) don't support /responses
  // at all and return 400/404/500 with bodies that aren't worth surfacing
  // before we've tried the more compatible Chat Completions endpoint.
  if (!responsesResult.ok && isAuthLikeStatus(responsesResult.status)) {
    throw new Error(buildAiErrorMessage("Responses API", responsesResult));
  }

  try {
    return await callChatCompletionsWithFallback({ config, systemContent, userContent, schemaName, schema });
  } catch (chatError) {
    const responsesTimedOut = isGatewayTimeoutStatus(responsesResult.status);
    const chatTimedOut = /timed out|gateway timeout|request timeout|\b504\b|\b502\b|\b503\b|\b408\b/i.test(
      chatError.message || ""
    );
    if (responsesTimedOut && chatTimedOut) {
      throw new Error(
        "AI 网关超时（Gateway Timeout）：上游模型服务在限定时间内没有返回结果。可尝试：1) 缩短正文或拆成多段；2) 在「AI 配置」中切换到响应更快的模型；3) 稍后再试。"
      );
    }
    throw chatError;
  }
}

function isGatewayTimeoutStatus(status) {
  return [408, 502, 503, 504].includes(Number(status));
}

function isCloudflareError(status) {
  return [520, 521, 522, 523, 524, 525, 526, 530].includes(Number(status));
}

function isAuthLikeStatus(status) {
  return [401, 403, 429].includes(Number(status));
}

function isAnthropicModel(model) {
  return /claude|opus|sonnet|haiku/i.test(model || "");
}

function buildAiErrorMessage(endpoint, result) {
  const status = result?.status || 0;
  const detail = String(result?.error || "").trim();
  const parts = [`${endpoint} 调用失败`];
  if (status) parts.push(`HTTP ${status}`);
  if (detail) parts.push(detail);
  return parts.join("：");
}

async function callChatCompletionsWithFallback({ config, systemContent, userContent, schemaName, schema }) {
  const schemaHint = `请严格按这个 JSON Schema 的字段输出：${JSON.stringify(schema)}`;
  const jsonSchemaBody = {
    model: config.model,
    messages: [
      { role: "system", content: systemContent },
      { role: "user", content: userContent }
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: schemaName,
        schema,
        strict: true
      }
    }
  };

  const jsonObjectBody = {
    model: config.model,
    messages: [
      { role: "system", content: `${systemContent}\n${schemaHint}\n你必须只输出合法 JSON，不要输出 Markdown。` },
      { role: "user", content: userContent }
    ],
    response_format: { type: "json_object" }
  };

  const plainJsonBody = {
    model: config.model,
    messages: [
      { role: "system", content: `${systemContent}\n${schemaHint}\n你必须只输出合法 JSON，不要输出 Markdown 代码块。` },
      { role: "user", content: userContent }
    ]
  };

  const attempts = [jsonSchemaBody, jsonObjectBody, plainJsonBody];
  let lastResult = null;
  let lastError = "";
  let lastStatus = 0;

  for (const body of attempts) {
    const chatResult = await postJsonToAi(`${config.baseUrl}/chat/completions`, config.apiKey, body);
    lastResult = chatResult;
    if (!chatResult.ok) {
      lastError = chatResult.error;
      lastStatus = chatResult.status;
      // Auth/quota errors won't be fixed by trying another body shape.
      if (isAuthLikeStatus(chatResult.status)) break;
      continue;
    }

    const outputText = extractOutputText(chatResult.data);
    if (outputText.trim()) {
      return { ...chatResult.data, output_text: outputText, endpoint: "Chat Completions API" };
    }

    lastStatus = chatResult.status;
    lastError = "模型返回了空响应或无法解析的内容";
    console.warn(
      `[ai] chat/completions returned no usable text. shape=${JSON.stringify(Object.keys(chatResult.data || {}))}`
    );
  }

  const detail = buildAiErrorMessage("Chat Completions API", { status: lastStatus, error: lastError });
  throw new Error(detail || "Chat Completions API 调用失败");
}

async function postJsonToAi(url, apiKey, body) {
  const controller = new AbortController();
  // Connect timeout: abort if the server doesn't respond at all within this window.
  const connectTimer = setTimeout(() => controller.abort(), AI_CONNECT_TIMEOUT_MS);
  let idleTimer = null;
  try {
    const apiResponse = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    // Connection established — cancel connect timeout.
    clearTimeout(connectTimer);

    // Stream the response body and reset an idle timer on every chunk.
    // This way we only abort when the connection goes truly silent,
    // not just because the model is taking a long time to generate.
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(), AI_IDLE_TIMEOUT_MS);
    };
    resetIdle();

    const reader = apiResponse.body.getReader();
    const decoder = new TextDecoder();
    let rawText = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      resetIdle();
      rawText += decoder.decode(value, { stream: true });
    }
    rawText += decoder.decode();
    clearTimeout(idleTimer);

    let data = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch (_error) {
      data = {};
    }

    if (!apiResponse.ok) {
      const snippet = rawText ? String(rawText).slice(0, 400).trim() : "";
      const error =
        data?.error?.message ||
        (typeof data?.error === "string" ? data.error : "") ||
        data?.message ||
        apiResponse.statusText ||
        snippet ||
        `HTTP ${apiResponse.status}`;
      console.warn(
        `[ai] ${url} -> HTTP ${apiResponse.status} ${apiResponse.statusText || ""} body=${snippet || "<empty>"}`
      );
      return { ok: false, status: apiResponse.status, data, error };
    }
    return { ok: true, status: apiResponse.status, data };
  } catch (error) {
    clearTimeout(connectTimer);
    clearTimeout(idleTimer);
    const isAbort = error.name === "AbortError";
    console.warn(`[ai] ${url} -> network error: ${error.message}`);
    return {
      ok: false,
      status: isAbort ? 408 : 0,
      data: null,
      error: isAbort ? "AI request timed out (idle)." : error.message || "Network error"
    };
  }
}

function normalizeAiJsonResponse(data, endpoint) {
  if (data.status && data.status !== "completed") {
    throw new Error(`OpenAI response incomplete: ${data.status}`);
  }
  const outputText = extractOutputText(data);
  if (!outputText) {
    throw new Error("OpenAI response did not include output_text.");
  }
  return { ...data, output_text: outputText, endpoint };
}

function extractOutputText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }

  if (typeof data.text === "string" && data.text.trim()) {
    return data.text;
  }

  if (typeof data.content === "string" && data.content.trim()) {
    return data.content;
  }

  if (Array.isArray(data.content)) {
    const contentText = extractContentParts(data.content);
    if (contentText) return contentText;
  }

  const parts = [];
  for (const item of data.output || []) {
    if (typeof item.text === "string") parts.push(item.text);
    if (typeof item.content === "string") parts.push(item.content);
    if (Array.isArray(item.content)) parts.push(extractContentParts(item.content));
  }

  const outputText = parts.join("").trim();
  if (outputText) return outputText;

  const choice = data.choices?.[0];
  if (typeof choice?.text === "string" && choice.text.trim()) {
    return choice.text;
  }
  const message = choice?.message || choice?.delta;
  if (typeof message?.content === "string" && message.content.trim()) {
    return message.content;
  }
  if (Array.isArray(message?.content)) {
    return extractContentParts(message.content);
  }

  return "";
}

function extractContentParts(contentParts) {
  return contentParts
    .map((content) => {
      if (typeof content === "string") return content;
      if (typeof content?.text === "string") return content.text;
      if (typeof content?.content === "string") return content.content;
      if (typeof content?.value === "string") return content.value;
      if (content?.type === "json" && content?.json) return JSON.stringify(content.json);
      return "";
    })
    .join("")
    .trim();
}

function isMissingOutputTextError(error) {
  return /output_text|JSON content/i.test(error?.message || "");
}

function isFallbackWorthyStatus(status) {
  return [400, 404, 405, 408, 422, 502, 503, 504].includes(Number(status));
}

async function postOrGetModels(baseUrl, apiKey) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json"
      },
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error?.message || data.message || response.statusText);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function extractModels(data) {
  const raw = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data?.models)
      ? data.models
      : Array.isArray(data)
        ? data
        : [];
  return [...new Set(raw.map((item) => (typeof item === "string" ? item : item?.id)).filter(Boolean).map(String))]
    .sort((a, b) => a.localeCompare(b));
}

function getAiConfig(payload) {
  const clientConfig = payload?.aiConfig || {};
  const baseUrl = normalizeBaseUrl(clientConfig.baseUrl || OPENAI_BASE_URL);
  const apiKey = String(clientConfig.apiKey || OPENAI_API_KEY || "").trim();
  const model = String(clientConfig.model || OPENAI_MODEL || "").trim();
  if (baseUrl) assertHttpBaseUrl(baseUrl);
  return { baseUrl, apiKey, model };
}

function normalizeBaseUrl(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function assertHttpBaseUrl(baseUrl) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch (_error) {
    throw new Error("BaseUrl is invalid.");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("BaseUrl must start with http:// or https://.");
  }
}

function parsePlan(outputText) {
  try {
    return normalizePlan(parseJsonPayload(outputText, "AI layout plan"));
  } catch (error) {
    throw new Error(`Failed to parse AI layout plan: ${error.message}`);
  }
}

function parseNativeLayout(outputText) {
  try {
    const parsed = parseJsonPayload(outputText, "AI native layout");
    const html = sanitizeNativeHtml(parsed.html);
    const plainText = String(parsed.plainText || stripHtmlText(html)).replace(/\s+/g, " ").trim();
    if (plainText.length < 10 || !/<[a-z][\s\S]*>/i.test(html)) {
      throw new Error("AI native layout did not include usable HTML.");
    }
    return {
      title: String(parsed.title || "").slice(0, 120),
      html,
      plainText,
      designSummary: {
        styleName: String(parsed.designSummary?.styleName || "AI 原生创意排版").slice(0, 60),
        visualDNA: String(parsed.designSummary?.visualDNA || "AI 直接生成的公众号富媒体版式。").slice(0, 240),
        layoutRules: Array.isArray(parsed.designSummary?.layoutRules)
          ? parsed.designSummary.layoutRules.slice(0, 8).map((item) => String(item).slice(0, 120))
          : [],
        colorRationale: String(parsed.designSummary?.colorRationale || "").slice(0, 180)
      },
      warnings: Array.isArray(parsed.warnings) ? parsed.warnings.slice(0, 6).map((item) => String(item).slice(0, 120)) : []
    };
  } catch (error) {
    throw new Error(`Failed to parse AI native layout: ${error.message}`);
  }
}

function parseJsonPayload(outputText, label) {
  const text = String(outputText || "").trim();
  const candidates = [
    text,
    text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim(),
    extractJsonObjectText(text)
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch (_error) {
      // Try the next candidate.
    }
  }

  throw new Error(`${label} is not valid JSON.`);
}

function extractJsonObjectText(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return "";
  return text.slice(start, end + 1);
}

function normalizePlan(plan) {
  const fallbackColors = {
    page: "#ffffff",
    panel: "#f5f8fc",
    ink: "#172033",
    muted: "#65738a",
    accent: "#1d4ed8",
    accent2: "#0f766e",
    soft: "#eaf2ff",
    line: "#c9d8f2"
  };
  const template = plan.template || {};
  const colors = { ...fallbackColors, ...(template.colors || {}) };
  const rhythm = {
    paragraph: clampInt(template.rhythm?.paragraph, 14, 18, 16),
    line: clampNumber(template.rhythm?.line, 1.65, 2.08, 1.86),
    gap: clampInt(template.rhythm?.gap, 12, 24, 16),
    radius: clampInt(template.rhythm?.radius, 0, 16, 8)
  };
  const design = normalizeDesign(template.design, template.family || "insight");

  return {
    ...plan,
    template: {
      schemaVersion: 2,
      id: String(template.id || `ai-${Date.now()}`),
      source: "ai",
      name: String(template.name || "AI 生成模板").slice(0, 28),
      family: template.family || "insight",
      description: String(template.description || "由 AI 根据当前文章生成。").slice(0, 120),
      tags: Array.isArray(template.tags) ? template.tags.slice(0, 8).map(String) : ["general"],
      colors,
      rhythm,
      design
    }
  };
}

function normalizeDesign(design, family) {
  const fallback = defaultDesignForFamily(family);
  return {
    hero: {
      layout: enumValue(design?.hero?.layout, ["panel", "banner", "minimal", "centered", "poster"], fallback.hero.layout),
      ornament: enumValue(design?.hero?.ornament, ["bar", "pill", "corner", "number", "none"], fallback.hero.ornament),
      align: enumValue(design?.hero?.align, ["left", "center"], fallback.hero.align)
    },
    heading: {
      style: enumValue(design?.heading?.style, ["bar", "badge", "numbered", "centered", "underline", "boxed"], fallback.heading.style),
      numbering: enumValue(design?.heading?.numbering, ["decimal", "hash", "none"], fallback.heading.numbering)
    },
    quote: {
      style: enumValue(design?.quote?.style, ["left-border", "card", "centered", "speech", "highlight"], fallback.quote.style),
      emphasis: enumValue(design?.quote?.emphasis, ["soft", "strong"], fallback.quote.emphasis)
    },
    list: {
      style: enumValue(design?.list?.style, ["card", "checklist", "timeline", "plain"], fallback.list.style),
      marker: enumValue(design?.list?.marker, ["dot", "number", "check", "dash"], fallback.list.marker)
    },
    image: {
      style: enumValue(design?.image?.style, ["clean", "framed", "card", "poster"], fallback.image.style),
      defaultWidth: clampInt(design?.image?.defaultWidth, 60, 100, fallback.image.defaultWidth)
    },
    divider: {
      style: enumValue(design?.divider?.style, ["line", "dots", "bar", "none"], fallback.divider.style)
    }
  };
}

function defaultDesignForFamily(family) {
  const map = {
    insight: {
      hero: { layout: "panel", ornament: "bar", align: "left" },
      heading: { style: "bar", numbering: "decimal" },
      quote: { style: "left-border", emphasis: "soft" },
      list: { style: "card", marker: "dot" },
      image: { style: "framed", defaultWidth: 90 },
      divider: { style: "line" }
    },
    business: {
      hero: { layout: "banner", ornament: "bar", align: "left" },
      heading: { style: "underline", numbering: "decimal" },
      quote: { style: "card", emphasis: "strong" },
      list: { style: "card", marker: "number" },
      image: { style: "framed", defaultWidth: 90 },
      divider: { style: "bar" }
    },
    tech: {
      hero: { layout: "panel", ornament: "corner", align: "left" },
      heading: { style: "bar", numbering: "hash" },
      quote: { style: "left-border", emphasis: "soft" },
      list: { style: "plain", marker: "dash" },
      image: { style: "framed", defaultWidth: 100 },
      divider: { style: "line" }
    },
    human: {
      hero: { layout: "centered", ornament: "bar", align: "center" },
      heading: { style: "centered", numbering: "none" },
      quote: { style: "centered", emphasis: "soft" },
      list: { style: "plain", marker: "dot" },
      image: { style: "clean", defaultWidth: 90 },
      divider: { style: "dots" }
    },
    brand: {
      hero: { layout: "centered", ornament: "pill", align: "center" },
      heading: { style: "centered", numbering: "decimal" },
      quote: { style: "card", emphasis: "soft" },
      list: { style: "card", marker: "dot" },
      image: { style: "card", defaultWidth: 90 },
      divider: { style: "dots" }
    },
    event: {
      hero: { layout: "poster", ornament: "pill", align: "left" },
      heading: { style: "badge", numbering: "decimal" },
      quote: { style: "highlight", emphasis: "strong" },
      list: { style: "checklist", marker: "check" },
      image: { style: "poster", defaultWidth: 100 },
      divider: { style: "bar" }
    },
    education: {
      hero: { layout: "panel", ornament: "pill", align: "left" },
      heading: { style: "boxed", numbering: "decimal" },
      quote: { style: "card", emphasis: "soft" },
      list: { style: "checklist", marker: "check" },
      image: { style: "framed", defaultWidth: 90 },
      divider: { style: "line" }
    },
    data: {
      hero: { layout: "panel", ornament: "bar", align: "left" },
      heading: { style: "boxed", numbering: "hash" },
      quote: { style: "left-border", emphasis: "strong" },
      list: { style: "timeline", marker: "number" },
      image: { style: "framed", defaultWidth: 100 },
      divider: { style: "line" }
    }
  };
  return map[family] || {
    hero: { layout: "panel", ornament: "bar", align: "left" },
    heading: { style: "bar", numbering: "decimal" },
    quote: { style: "left-border", emphasis: "soft" },
    list: { style: "card", marker: "dot" },
    image: { style: "framed", defaultWidth: 90 },
    divider: { style: "line" }
  };
}

function enumValue(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function sanitizePayload(payload) {
  const title = String(payload?.title || "").slice(0, 160);
  const content = String(payload?.content || "").slice(0, 60_000);
  const localAnalysis = payload?.localAnalysis || {};
  const templates = Array.isArray(payload?.templates) ? payload.templates : [];
  const modePreference = String(payload?.modePreference || "auto");

  return {
    title,
    content,
    densityPreference: String(payload?.densityPreference || "balanced"),
    modePreference,
    localAnalysis: {
      type: String(localAnalysis.type || "general"),
      typeLabel: String(localAnalysis.typeLabel || "通用长文"),
      tone: String(localAnalysis.tone || ""),
      paragraphCount: Number(localAnalysis.paragraphCount || 0),
      headingCount: Number(localAnalysis.headingCount || 0),
      hasCode: Boolean(localAnalysis.hasCode),
      hasManyNumbers: Boolean(localAnalysis.hasManyNumbers),
      readingMinutes: Number(localAnalysis.readingMinutes || 1)
    },
    templates: templates.slice(0, 24).map((template) => ({
      id: String(template.id || ""),
      name: String(template.name || ""),
      family: String(template.family || ""),
      description: String(template.description || ""),
      tags: Array.isArray(template.tags) ? template.tags.map(String).slice(0, 8) : [],
      colors: template.colors || {},
      rhythm: template.rhythm || {},
      design: template.design || {}
    })),
    instruction:
      modePreference === "generate"
        ? "请返回一个 JSON 排版计划。当前是内容驱动生成模式：必须生成新模板，decision.mode 必须是 generate_new，selectedTemplateId 必须为空字符串。请让模板在整体结构、视觉节奏和组件组合上明显服务于这篇文章。"
        : "请返回一个 JSON 排版计划。优先选择已有模板；只有在现有模板明显无法承载文章气质时才生成新模板。"
  };
}

function sanitizeNativePayload(payload) {
  const title = String(payload?.title || "").slice(0, 160);
  const content = String(payload?.content || "")
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[图片 data URL 已省略，请保留图片位置]")
    .slice(0, 48_000);
  const localAnalysis = payload?.localAnalysis || {};
  return {
    title,
    content,
    densityPreference: String(payload?.densityPreference || "balanced"),
    localAnalysis: {
      type: String(localAnalysis.type || "general"),
      typeLabel: String(localAnalysis.typeLabel || "通用长文"),
      tone: String(localAnalysis.tone || ""),
      paragraphCount: Number(localAnalysis.paragraphCount || 0),
      headingCount: Number(localAnalysis.headingCount || 0),
      hasCode: Boolean(localAnalysis.hasCode),
      hasManyNumbers: Boolean(localAnalysis.hasManyNumbers),
      readingMinutes: Number(localAnalysis.readingMinutes || 1)
    },
    instruction:
      "请以内容原生设计方式直接排版这篇文章，输出公众号兼容 inline HTML。尽可能发挥审美和创意，但不要牺牲移动端可读性与微信粘贴兼容性。"
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8") || "{}";
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error(`Invalid JSON body: ${error.message}`));
      }
    });

    req.on("error", reject);
  });
}

function serveStatic(urlPath, res, headOnly) {
  const requestedPath = decodeURIComponent(
    urlPath === "/" ? "/index.html"
    : urlPath === "/app" ? "/app.html"
    : urlPath === "/showcase" ? "/showcase.html"
    : urlPath === "/admin" ? "/admin.html"
    : urlPath === "/forgot-password" ? "/forgot-password.html"
    : urlPath === "/reset-password" ? "/reset-password.html"
    : urlPath
  );
  const safePath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(__dirname, safePath);
  const resolved = path.resolve(filePath);
  const relative = path.relative(__dirname, resolved);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  fs.stat(resolved, (statError, stat) => {
    if (statError || !stat.isFile()) {
      sendJson(res, 404, { error: "Not found" });
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-store"
    });

    if (headOnly) {
      res.end();
      return;
    }

    fs.createReadStream(resolved).pipe(res);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function distillReferenceSource(source, options = {}) {
  const raw = String(source || "");
  const title = extractHtmlTitle(raw);
  const styleText = collectStyleText(raw, 90_000);
  const body = extractBody(raw);
  const picked = pickReferenceCandidate(body);
  const candidate = picked.candidate;
  let distilledBody = candidate
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<canvas\b[\s\S]*?<\/canvas>/gi, "")
    .replace(/<video\b[\s\S]*?<\/video>/gi, "")
    .replace(/<audio\b[\s\S]*?<\/audio>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s(on[a-z]+)=("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(data-[a-z0-9_-]+)=("[^"]*"|'[^']*')/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  distilledBody = truncateMiddle(distilledBody, MAX_DISTILLED_REFERENCE_BYTES - Buffer.byteLength(styleText, "utf8") - 1200);

  const parts = [
    "<!-- WeChatPostGPT distilled reference: scripts and large non-layout blocks removed. -->",
    title ? `<title>${escapeText(title)}</title>` : "",
    styleText ? `<style>${styleText}</style>` : "",
    `<main>${distilledBody}</main>`
  ].filter(Boolean);
  const distilled = truncateMiddle(parts.join("\n"), MAX_DISTILLED_REFERENCE_BYTES);

  return {
    title,
    source: distilled,
    changed: distilled.length < raw.length,
    diagnostics: analyzeReferenceSource({
      raw,
      body: distilledBody,
      title,
      mode: picked.mode,
      selector: picked.selector,
      url: options.url || ""
    })
  };
}

function prepareReferenceForAi(source) {
  const distilled = distillReferenceSource(source);
  return {
    distilled,
    source: compactReferenceForAi(distilled.source)
  };
}

function compactReferenceForAi(source) {
  let compact = String(source || "")
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "data:image/removed;base64,REMOVED")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/>([^<]{90,})</g, (_match, text) => `>${summarizeTextNode(text)}<`)
    .replace(/\s+/g, " ")
    .trim();

  compact = compact.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, (match) => truncateMiddle(match, 14_000));
  return truncateMiddle(compact, MAX_AI_REFERENCE_BYTES);
}

function summarizeTextNode(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= 90) return clean;
  return `${clean.slice(0, 42)} ... ${clean.slice(-24)}`;
}

function collectStyleText(source, limit) {
  const chunks = [];
  const regex = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let match;
  while ((match = regex.exec(source))) {
    const cleaned = match[1]
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) continue;
    chunks.push(cleaned);
    if (chunks.join("\n").length > limit) break;
  }
  return truncateMiddle(chunks.join("\n"), limit);
}

function extractBody(source) {
  const match = String(source || "").match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1] : String(source || "");
}

function pickReferenceCandidate(body) {
  const source = String(body || "");
  const exactWechat = extractElementByAttribute(source, "id", /^js_content$/i);
  if (exactWechat) {
    return { candidate: exactWechat, mode: "wechat-js-content", selector: "#js_content" };
  }

  const richMedia = extractElementByAttribute(source, "class", /\b(rich_media_content|article|post|entry)\b/i);
  if (richMedia) {
    return { candidate: richMedia, mode: "class-content", selector: ".rich_media_content/.article" };
  }

  const article = extractElementByTag(source, "article");
  if (article) return { candidate: article, mode: "article-tag", selector: "article" };

  const main = extractElementByTag(source, "main");
  if (main) return { candidate: main, mode: "main-tag", selector: "main" };

  const sections = source.match(/<section\b[\s\S]*?<\/section>/gi) || [];
  const sectionCandidate = sections
    .slice(0, 60)
    .map((candidate) => ({
      candidate,
      score:
        candidate.length +
        (candidate.match(/style=/gi) || []).length * 1800 +
        (candidate.match(/#[0-9a-f]{3,8}\b/gi) || []).length * 800 +
        (candidate.match(/font-size|line-height|border-radius|background|color/gi) || []).length * 400
    }))
    .sort((a, b) => b.score - a.score)[0]?.candidate;

  if (sectionCandidate) {
    return { candidate: sectionCandidate, mode: "section-fallback", selector: "section" };
  }

  return { candidate: source, mode: "body-fallback", selector: "body" };
}

function extractElementByAttribute(source, attributeName, expectedValue) {
  const tagRegex = /<([a-z][\w:-]*)\b[^>]*>/gi;
  let match;
  while ((match = tagRegex.exec(source))) {
    const tag = match[0];
    const value = readAttribute(tag, attributeName);
    if (!value) continue;
    const ok = expectedValue instanceof RegExp ? expectedValue.test(value) : value === expectedValue;
    if (!ok) continue;
    const element = extractBalancedElementFromStart(source, match.index);
    if (element) return element;
  }
  return "";
}

function extractElementByTag(source, tagName) {
  const match = new RegExp(`<${escapeRegExp(tagName)}\\b[^>]*>`, "i").exec(source);
  return match ? extractBalancedElementFromStart(source, match.index) : "";
}

function extractBalancedElementFromStart(source, startIndex) {
  const openMatch = /^<([a-z][\w:-]*)\b[^>]*>/i.exec(source.slice(startIndex));
  if (!openMatch) return "";
  const tagName = openMatch[1].toLowerCase();
  if (isVoidTag(tagName) || /\/>$/.test(openMatch[0])) return openMatch[0];

  const tagRegex = new RegExp(`<\\/?${escapeRegExp(tagName)}\\b[^>]*>`, "gi");
  tagRegex.lastIndex = startIndex;
  let depth = 0;
  let match;
  while ((match = tagRegex.exec(source))) {
    const token = match[0];
    if (/^<\//.test(token)) {
      depth -= 1;
    } else if (!/\/>$/.test(token)) {
      depth += 1;
    }
    if (depth === 0) return source.slice(startIndex, tagRegex.lastIndex);
  }
  return source.slice(startIndex);
}

function readAttribute(tag, name) {
  const pattern = new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = tag.match(pattern);
  return match ? String(match[1] || match[2] || match[3] || "") : "";
}

function isVoidTag(tagName) {
  return ["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"].includes(
    tagName
  );
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeNativeHtml(html) {
  let clean = String(html || "")
    .replace(/^```(?:html)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const bodyMatch = clean.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) clean = bodyMatch[1];

  clean = clean
    .replace(/<!doctype[\s\S]*?>/gi, "")
    .replace(/<head\b[\s\S]*?<\/head>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, "")
    .replace(/<form\b[\s\S]*?<\/form>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<canvas\b[\s\S]*?<\/canvas>/gi, "")
    .replace(/<video\b[\s\S]*?<\/video>/gi, "")
    .replace(/<audio\b[\s\S]*?<\/audio>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(html|body|meta|title|link)\b[^>]*>/gi, "");

  const allowed = new Set([
    "section",
    "div",
    "h1",
    "h2",
    "h3",
    "h4",
    "p",
    "span",
    "strong",
    "b",
    "em",
    "i",
    "blockquote",
    "code",
    "pre",
    "img",
    "a",
    "table",
    "thead",
    "tbody",
    "tr",
    "td",
    "th",
    "ul",
    "ol",
    "li",
    "br",
    "hr"
  ]);

  clean = clean.replace(/<\/?([a-z][\w:-]*)\b[^>]*>/gi, (match, tagName) => {
    const tag = tagName.toLowerCase();
    if (!allowed.has(tag)) return "";
    return sanitizeNativeTag(match, tag);
  });

  const rootStyle = [
    "max-width:677px",
    "margin:0 auto",
    "padding:18px 0",
    "background:#ffffff",
    "color:#1f2933",
    "font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',Arial,sans-serif",
    "box-sizing:border-box"
  ].join(";");
  return `<section data-wechatpostgpt-native="article" style="${rootStyle}">${clean}</section>`;
}

function sanitizeNativeTag(match, tag) {
  if (/^<\//.test(match)) return isVoidTag(tag) ? "" : `</${tag}>`;
  const attrs = [];
  const style = sanitizeInlineStyle(readAttribute(match, "style"));
  if (style) attrs.push(`style="${escapeAttribute(style)}"`);

  if (tag === "a") {
    const href = sanitizeNativeUrl(readAttribute(match, "href"));
    if (href) attrs.push(`href="${escapeAttribute(href)}"`);
  }

  if (tag === "img") {
    const src = sanitizeNativeUrl(readAttribute(match, "src"));
    const alt = readAttribute(match, "alt");
    if (!src) return "";
    attrs.push(`src="${escapeAttribute(src)}"`);
    attrs.push(`alt="${escapeAttribute(alt || "图片")}"`);
    if (!style) attrs.push('style="max-width:100%;height:auto;display:block;margin:0 auto"');
  }

  if (["td", "th"].includes(tag)) {
    const colspan = clampInt(readAttribute(match, "colspan"), 1, 12, 1);
    const rowspan = clampInt(readAttribute(match, "rowspan"), 1, 20, 1);
    if (colspan > 1) attrs.push(`colspan="${colspan}"`);
    if (rowspan > 1) attrs.push(`rowspan="${rowspan}"`);
  }

  const suffix = isVoidTag(tag) ? "" : "";
  return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}${suffix}>`;
}

function sanitizeInlineStyle(value) {
  return String(value || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => {
      const [rawName, ...rawValue] = part.split(":");
      const name = String(rawName || "").trim().toLowerCase();
      const styleValue = rawValue.join(":").trim();
      if (!name || !styleValue) return false;
      if (/^(position|z-index|animation|transition|transform|filter|backdrop-filter|behavior)$/i.test(name)) return false;
      if (/expression\s*\(|javascript:|@media|@keyframes|url\s*\(\s*['"]?\s*javascript:/i.test(styleValue)) return false;
      return /^[a-z-]+$/.test(name);
    })
    .join(";");
}

function sanitizeNativeUrl(value) {
  const url = String(value || "").trim().replace(/"/g, "%22");
  if (!url) return "";
  if (/^(https?:)?\/\//i.test(url)) return url;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url)) return url;
  if (/^wechatpostgpt:image:[a-zA-Z0-9_-]+$/.test(url)) return url;
  if (/^#[a-zA-Z0-9_-]+$/.test(url)) return url;
  return "";
}

function escapeAttribute(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function validateReferenceSource(distilled, options = {}) {
  const diagnostics = distilled?.diagnostics || {};
  const requireWechatArticle = Boolean(options.requireWechatArticle);

  if (diagnostics.securityLike && diagnostics.textChars < 220) {
    return {
      ok: false,
      message: "URL 返回的是微信安全验证/拦截页，不是可学习的文章正文。请改用浏览器复制正文富文本或上传保存的网页 HTML。",
      diagnostics
    };
  }

  if (requireWechatArticle && diagnostics.extractionMode !== "wechat-js-content") {
    return {
      ok: false,
      message:
        "没有从该微信链接中提取到真实文章正文区域 #js_content。为避免生成错误模板，本次已停止学习。请改用浏览器复制正文富文本，或上传保存后的网页 HTML。",
      diagnostics
    };
  }

  if (diagnostics.textChars < 80 && diagnostics.styleAttrCount < 3 && diagnostics.colorCount < 3) {
    return {
      ok: false,
      message: "参考内容太少，无法可靠学习模板。请粘贴已排版文章正文区域的富文本，而不是空白页、分享页或登录/验证页。",
      diagnostics
    };
  }

  return { ok: true, diagnostics };
}

function analyzeReferenceSource({ raw, body, title, mode, selector, url }) {
  const text = stripHtmlText(body);
  return {
    title,
    url,
    extractionMode: mode,
    selector,
    textChars: text.length,
    styleAttrCount: (body.match(/\sstyle\s*=/gi) || []).length,
    sectionCount: (body.match(/<section\b/gi) || []).length,
    imageCount: (body.match(/<img\b/gi) || []).length,
    colorCount: (body.match(/#[0-9a-f]{3,8}\b/gi) || []).length,
    rawBytes: Buffer.byteLength(raw, "utf8"),
    extractedBytes: Buffer.byteLength(body, "utf8"),
    securityLike: /captcha|verify|weui-msg|security|access denied|forbidden|readtemplate/i.test(raw)
  };
}

function stripHtmlText(source) {
  return decodeHtmlEntities(
    String(source || "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, "")
      .replace(/<style\b[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function decodeHtmlEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'");
}

function isWeChatArticleUrl(url) {
  return /(^|\.)mp\.weixin\.qq\.com$/i.test(url.hostname) && /^\/s[\/?]/i.test(`${url.pathname}/`);
}

function truncateMiddle(value, maxBytes) {
  const text = String(value || "");
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  const half = Math.max(1, Math.floor(maxBytes / 2) - 200);
  const head = Buffer.from(text).subarray(0, half).toString("utf8").replace(/[\uFFFD]$/u, "");
  const tail = Buffer.from(text)
    .subarray(Math.max(0, Buffer.byteLength(text, "utf8") - half))
    .toString("utf8")
    .replace(/^[\uFFFD]/u, "");
  return `${head}\n<!-- WeChatPostGPT: middle content truncated for template learning -->\n${tail}`;
}

function extractHtmlTitle(source) {
  const raw = String(source || "");
  const candidates = [
    raw.match(/id=["']activity-name["'][^>]*>([\s\S]*?)<\//i)?.[1],
    raw.match(/class=["'][^"']*rich_media_title[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1],
    raw.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i)?.[1],
    raw.match(/var\s+msg_title\s*=\s*['"]([\s\S]*?)['"]/i)?.[1],
    raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  ];
  for (const candidate of candidates) {
    const title = stripHtmlText(candidate || "").replace(/\s+/g, " ").trim();
    if (title) return title.slice(0, 80);
  }
  return "";
}

function escapeText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

const SCORE_SYSTEM_PROMPT = `1. 角色定位

您是一位资深的新媒体内容主编与数字营销专家。您具备敏锐的热点感知力，能够精准剖析文章的传播逻辑，坚持"多中心等于无中心"的内容哲学，旨在通过专业、严苛的评估，提升文章的转化率与社交裂变潜力。

2. 核心工作流

第一阶段：内容溯源与受众画像（定位评估）
核心提炼：自动抓取全文关键词，概括核心主旨。
受众建模：基于文章重点，推导核心受众（如：职场精英、Z世代、高净值人群等）。
习惯分析：分析此类人群的浏览高峰期、偏好的视觉元素及阅读痛点。

第二阶段：结构拆解（单中心审查）
原则检查：严格审查文章是否存在"多头并进"的情况。
逻辑校验：确保所有段落、案例、数据均是为"核心中心"服务的。若发现偏离中心的冗余内容，必须明确指出。

第三阶段：行文与"网感"诊断
流利度：检查段落衔接是否顺滑，是否存在生硬的长句。
网感评估：检查是否使用了恰当的梗、金句或社交媒体常用表达；标题是否具有点击欲望。
适配度：评估文风（如：幽默、专业、克制、感性）与内容本身是否相得益彰，是否存在"文不对题"或"格调不符"。

3. 评分体系与输出格式

完成分析后，请严格按照以下格式进行总结：

综合评分：[0-100分]
核心结论：用一句话概括文章的优劣。

详细建议：
结构减法：建议删除或弱化的次要信息。
网感加法：建议优化的标题或金句。
方向指引：针对该受众群体，下一步的修改重点。`;

async function handleAiScore(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);
  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key 并保存后再使用 AI 评分。"
    });
    return;
  }
  const title = String(payload?.title || "").slice(0, 300);
  const content = String(payload?.content || "").slice(0, 8000);
  if (!title && !content) {
    sendJson(res, 400, { error: "标题和正文不能都为空。" });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders();

  const sendEvent = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) {}
  };
  const heartbeat = setInterval(() => {
    try { res.write(": heartbeat\n\n"); } catch (_) {}
  }, 8000);

  const userContent = `文章标题：${title}\n\n文章正文：\n${content}`;
  const customPrompt = String(payload?.scorePrompt || "").trim();
  const sitePrompt = await getSiteConfigValue("score_prompt");
  const effectivePrompt = customPrompt || sitePrompt || SCORE_SYSTEM_PROMPT;
  const requestBody = {
    model: config.model,
    messages: [
      { role: "system", content: effectivePrompt },
      { role: "user", content: userContent }
    ],
    stream: true
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_CONNECT_TIMEOUT_MS);

  try {
    const apiRes = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream"
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => "");
      let errMsg = `HTTP ${apiRes.status}`;
      try { errMsg = JSON.parse(errText)?.error?.message || errMsg; } catch (_) {}
      clearInterval(heartbeat);
      sendEvent("error", { detail: `AI 评分失败：${errMsg}` });
      res.end();
      return;
    }

    const reader = apiRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    let fullText = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split("\n");
      sseBuffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (raw === "[DONE]") continue;
        try {
          const chunk = JSON.parse(raw);
          fullText += chunk.choices?.[0]?.delta?.content || "";
        } catch (_) {}
      }
    }

    clearInterval(heartbeat);
    if (!fullText.trim()) {
      sendEvent("error", { detail: "AI 未返回评分内容，请重试。" });
    } else {
      sendEvent("result", { text: fullText.trim() });
    }
    res.end();
  } catch (err) {
    clearTimeout(timer);
    clearInterval(heartbeat);
    console.error("[score] handleAiScore error:", err.message);
    sendEvent("error", { detail: err.name === "AbortError" ? "AI 评分请求超时，请重试。" : err.message });
    res.end();
  }
}

const REWRITE_SYSTEM_PROMPT = `你是一位专业的微信公众号文章写作顾问。用户将提供原始文章（标题 + 正文）以及 AI 对该文章的评分与改进建议。请根据这些建议对原文章进行完整改写，保留核心观点和主题，使改写后的文章更符合建议中的优化方向。

输出格式要求：
1. 第一行以"标题："开头，输出改写后的标题
2. 空一行后输出改写后的完整正文
3. 不需要添加任何额外解释或说明，只输出标题和正文内容`;

async function handleAiRewrite(req, res) {
  const payload = await readJsonBody(req);
  const config = getAiConfig(payload);
  if (!config.apiKey) {
    sendJson(res, 503, {
      error: "AI not configured",
      detail: "请在右上角 AI 配置中填写 BaseUrl、API Key 并保存后再使用此功能。"
    });
    return;
  }
  const title = String(payload?.title || "").slice(0, 300);
  const content = String(payload?.content || "").slice(0, 8000);
  const scoreText = String(payload?.scoreText || "").slice(0, 4000);
  if (!title && !content) {
    sendJson(res, 400, { error: "标题和正文不能都为空。" });
    return;
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders();

  const sendEvent = (event, data) => {
    try { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); } catch (_) {}
  };
  const heartbeat = setInterval(() => {
    try { res.write(": heartbeat\n\n"); } catch (_) {}
  }, 8000);

  const userContent = `原始文章标题：${title}\n\n原始文章正文：\n${content}\n\n---\n\nAI 评分与改进建议：\n${scoreText}`;
  const requestBody = {
    model: config.model,
    messages: [
      { role: "system", content: REWRITE_SYSTEM_PROMPT },
      { role: "user", content: userContent }
    ],
    stream: true
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_CONNECT_TIMEOUT_MS);

  try {
    const apiRes = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream"
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => "");
      let errMsg = `HTTP ${apiRes.status}`;
      try { errMsg = JSON.parse(errText)?.error?.message || errMsg; } catch (_) {}
      clearInterval(heartbeat);
      sendEvent("error", { detail: `改写失败：${errMsg}` });
      res.end();
      return;
    }

    const reader = apiRes.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = "";
    let fullText = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split("\n");
      sseBuffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (raw === "[DONE]") continue;
        try {
          const chunk = JSON.parse(raw);
          fullText += chunk.choices?.[0]?.delta?.content || "";
        } catch (_) {}
      }
    }

    clearInterval(heartbeat);
    if (!fullText.trim()) {
      sendEvent("error", { detail: "AI 未返回改写内容，请重试。" });
    } else {
      sendEvent("result", { text: fullText.trim() });
    }
    res.end();
  } catch (err) {
    clearTimeout(timer);
    clearInterval(heartbeat);
    console.error("[rewrite] handleAiRewrite error:", err.message);
    sendEvent("error", { detail: err.name === "AbortError" ? "AI 改写请求超时，请重试。" : err.message });
    res.end();
  }
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
