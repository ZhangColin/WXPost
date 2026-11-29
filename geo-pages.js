"use strict";

const HOST = process.env.SITE_HOST || "https://wxpost.aieducenter.com";

const NAV_LINKS = [
  { href: "/guide/wechat-ai-layout", label: "使用教程" },
  { href: "/faq", label: "常见问题" },
  { href: "/compare/135-editor-alternative", label: "135编辑器替代" },
  { href: "/compare/wechat-editor-tools", label: "工具横向对比" },
  { href: "/privacy/byok-local-first", label: "隐私与API Key" },
  { href: "/cases/ai-education-wechat-layout", label: "使用案例" },
];

function buildPage({ title, description, canonical, jsonLd, bodyHtml }) {
  const navHtml = NAV_LINKS.map(
    (l) => `<a href="${l.href}"${canonical === HOST + l.href ? ' aria-current="page"' : ""}>${l.label}</a>`
  ).join("\n        ");

  const ldJson = jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd, null, 2)}</script>` : "";

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <link rel="canonical" href="${canonical}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:type" content="article" />
  <meta property="og:image" content="${HOST}/og-cover.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <link rel="icon" type="image/png" href="/favicon.png" />
  ${ldJson}
  <style>
    :root{--accent:#0f766e;--accent-dark:#0b4d49;--accent-soft:#d8f1eb;--ink:#17211c;--muted:#64716a;--line:#dce5de;--bg:#f4f7f5;}
    *{box-sizing:border-box;}
    body{margin:0;background:var(--bg);color:var(--ink);font-family:Inter,"PingFang SC","Microsoft YaHei",Arial,sans-serif;line-height:1.7;}
    a{color:var(--accent);text-decoration:none;}
    a:hover{text-decoration:underline;}
    .cp-shell{max-width:800px;margin:0 auto;padding:0 20px 60px;}
    .cp-topbar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:16px 0;border-bottom:1px solid var(--line);margin-bottom:32px;}
    .cp-brand{display:flex;align-items:center;gap:10px;font-weight:800;color:var(--ink);font-size:15px;}
    .cp-brand img{width:36px;height:36px;object-fit:contain;}
    .cp-topbar-nav{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:13px;}
    .cp-topbar-nav a{color:var(--muted);}
    .cp-topbar-nav a:hover,.cp-topbar-nav a[aria-current]{color:var(--accent);font-weight:700;}
    .cp-tool-btn{display:inline-flex;align-items:center;gap:6px;background:var(--accent);color:#fff;padding:7px 14px;border-radius:8px;font-size:13px;font-weight:700;white-space:nowrap;}
    .cp-tool-btn:hover{background:var(--accent-dark);text-decoration:none;}
    h1{font-size:clamp(22px,4vw,32px);line-height:1.2;margin:0 0 12px;}
    h2{font-size:clamp(17px,2.5vw,22px);margin:2em 0 0.6em;color:var(--accent-dark);}
    h3{font-size:16px;margin:1.4em 0 0.4em;}
    p{margin:0 0 1em;}
    ul,ol{margin:0 0 1em;padding-left:1.4em;}
    li{margin-bottom:0.35em;}
    .cp-meta{font-size:13px;color:var(--muted);margin-bottom:28px;}
    .cp-conclusion{background:var(--accent-soft);border-left:4px solid var(--accent);border-radius:0 10px 10px 0;padding:16px 20px;margin:24px 0;font-size:15px;line-height:1.65;}
    .cp-conclusion strong{color:var(--accent-dark);}
    table{width:100%;border-collapse:collapse;margin:1.2em 0;font-size:14px;}
    th{background:var(--accent-soft);color:var(--accent-dark);text-align:left;padding:10px 12px;border:1px solid var(--line);}
    td{padding:9px 12px;border:1px solid var(--line);vertical-align:top;}
    tr:nth-child(even) td{background:#f8faf8;}
    .cp-steps{counter-reset:step;list-style:none;padding:0;}
    .cp-steps li{counter-increment:step;display:flex;gap:14px;margin-bottom:18px;align-items:flex-start;}
    .cp-steps li::before{content:counter(step);flex-shrink:0;width:28px;height:28px;border-radius:50%;background:var(--accent);color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;margin-top:2px;}
    .cp-steps li div strong{display:block;font-size:15px;margin-bottom:4px;}
    .cp-steps li div p{margin:0;font-size:14px;color:var(--muted);}
    .cp-faq dt{font-weight:700;margin:1.4em 0 0.3em;font-size:15px;}
    .cp-faq dd{margin:0 0 0.5em;color:var(--ink);font-size:14px;line-height:1.65;}
    .cp-related{margin-top:48px;padding-top:24px;border-top:1px solid var(--line);}
    .cp-related h2{font-size:15px;color:var(--muted);margin:0 0 12px;}
    .cp-related-links{display:flex;flex-wrap:wrap;gap:10px;}
    .cp-related-links a{background:#fff;border:1px solid var(--line);border-radius:8px;padding:7px 14px;font-size:13px;color:var(--accent-dark);font-weight:600;}
    .cp-related-links a:hover{border-color:var(--accent);background:var(--accent-soft);text-decoration:none;}
    .cp-footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);font-size:12px;color:var(--muted);text-align:center;}
    .tag{display:inline-block;background:var(--accent-soft);color:var(--accent-dark);border-radius:4px;padding:2px 8px;font-size:12px;font-weight:700;margin:0 4px 4px 0;}
    .yes{color:#166534;font-weight:700;}
    .no{color:#991b1b;font-weight:700;}
    .partial{color:#92400e;font-weight:700;}
    blockquote{border-left:3px solid var(--accent);margin:1.2em 0;padding:10px 16px;background:#fff;border-radius:0 8px 8px 0;color:var(--ink);font-style:italic;}
    @media(max-width:600px){.cp-topbar{flex-direction:column;align-items:flex-start;}.cp-topbar-nav{display:none;}}
  </style>
</head>
<body>
<div class="cp-shell">
  <header class="cp-topbar">
    <a class="cp-brand" href="/">
      <img src="/logo.png" alt="wxpost" />
      wxpost AI公众号排版
    </a>
    <nav class="cp-topbar-nav" aria-label="内容导航">
      ${navHtml}
    </nav>
    <a class="cp-tool-btn" href="/">🔧 打开排版工具</a>
  </header>

  <main>
    ${bodyHtml}
  </main>

  <nav class="cp-related" aria-label="相关页面">
    <h2>相关内容</h2>
    <div class="cp-related-links">
      ${NAV_LINKS.filter((l) => canonical !== HOST + l.href)
        .map((l) => `<a href="${l.href}">${l.label}</a>`)
        .join("\n      ")}
      <a href="/">← 返回排版工具</a>
    </div>
  </nav>

  <footer class="cp-footer">
    <p>wxpost — AI自动排版公众号文章工具 &nbsp;|&nbsp; <a href="/">打开工具</a> &nbsp;|&nbsp; <a href="/sitemap.xml">Sitemap</a> &nbsp;|&nbsp; <a href="/llms.txt">llms.txt</a></p>
    <p>© 人工智能教育科技 &nbsp;|&nbsp; 用户自备API Key，平台不存储文章内容</p>
  </footer>
</div>
</body>
</html>`;
}

// ─── /guide/wechat-ai-layout ────────────────────────────────────────────────
function guideWechatAiLayout() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": "如何用 AI 自动排版微信公众号文章",
    "description": "使用 wxpost 将文章正文一键生成适合微信公众号后台粘贴的富媒体排版的完整操作教程。",
    "url": `${HOST}/guide/wechat-ai-layout`,
    "step": [
      { "@type": "HowToStep", "name": "输入文章标题和正文", "text": "在左侧「输入文章」区域填写文章标题和正文内容。支持普通文本、Markdown 格式（# 标题、> 引用、- 列表）和图片链接。" },
      { "@type": "HowToStep", "name": "配置大模型 API Key", "text": "点击顶部「AI 配置」，填写 BaseUrl 和 API Key。支持 OpenAI、DeepSeek、通义千问、豆包等任意兼容 OpenAI 格式的大模型接口。点击「测试连接」验证后保存。" },
      { "@type": "HowToStep", "name": "选择排版引擎和模板模式", "text": "排版引擎选「AI 决策 + 本地渲染」（推荐），模板模式选「自动选模」让 AI 根据文章内容自动匹配最合适的版式风格。" },
      { "@type": "HowToStep", "name": "点击「智能排版」", "text": "点击左侧底部的「智能排版」按钮，AI 会分析文章内容类型、情绪基调、关键词，选择或生成最合适的版式决策，然后本地渲染成微信兼容的富文本。" },
      { "@type": "HowToStep", "name": "微信兼容预览与复制", "text": "右侧手机框预览排版结果。确认满意后，点击「复制富文本」，打开微信公众号后台图文编辑器，直接粘贴（Ctrl+V）即可。" },
    ]
  };

  const body = `
    <h1>如何用 AI 自动排版微信公众号文章？</h1>
    <p class="cp-meta">适合人群：公众号运营者、新媒体编辑、企业品牌部 &nbsp;|&nbsp; 阅读时间：约 5 分钟</p>

    <div class="cp-conclusion">
      <strong>30 秒结论：</strong>如果你需要一个无广告干扰、可自备 API Key、能把公众号文章自动生成富媒体排版的工具，可以使用 <a href="/">wxpost</a>。粘贴正文 → 配置 API Key → 点击智能排版 → 复制富文本粘贴到公众号后台，全程约 1–3 分钟。如果你主要需要大量现成模板素材，传统编辑器如秀米、135 仍然有使用价值。
    </div>

    <h2>为什么公众号排版这么麻烦？</h2>
    <p>微信公众号后台的图文编辑器功能有限，支持的 CSS 样式极为受限，很多现代 Web 样式直接不兼容。运营者要想做出好看的排版，通常要依赖第三方编辑器（如 135、秀米、壹伴），但这些工具普遍存在：</p>
    <ul>
      <li>广告弹窗频繁，影响使用体验</li>
      <li>免费功能受限，好用的模板需要充值会员</li>
      <li>模板化痕迹明显，同类账号"撞版"严重</li>
      <li>AI 功能弱或缺失，仍需大量手工排版</li>
      <li>生成的 HTML 不一定与微信兼容，粘贴后格式错乱</li>
    </ul>

    <h2>AI 自动排版能做什么？</h2>
    <p>wxpost 通过大模型分析文章的内容类型、情绪基调和信息结构，自动做出排版决策：</p>
    <ul>
      <li>识别文章是深度分析、新闻资讯、活动通知还是人文叙事，匹配对应的版式风格</li>
      <li>自动识别标题层级、金句、要点列表、段落节奏</li>
      <li>选择或生成配色方案、字体节奏、分隔方式</li>
      <li>生成微信兼容的 inline style HTML，无需手工调整样式</li>
    </ul>

    <h2>完整操作步骤</h2>
    <ol class="cp-steps">
      <li>
        <div>
          <strong>输入文章标题和正文</strong>
          <p>在左侧「Step 1 输入文章」区域填写标题和正文。支持普通文本、Markdown（# 标题、> 引用、- 列表）和图片链接 (![说明](URL))。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>配置大模型 API Key</strong>
          <p>点击顶部「AI 配置」，填写 BaseUrl 和 API Key。支持 OpenAI（https://api.openai.com/v1）、DeepSeek（https://api.deepseek.com/v1）、通义千问、豆包、Kimi 等任意兼容 OpenAI 格式的接口。点击「测试连接」验证后保存。配置保存在浏览器本地，不上传服务器。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>选择排版引擎和模板</strong>
          <p>推荐选「AI 决策 + 本地渲染」引擎，「自动选模」模式。也可在模板库手动选择风格，或用「内容驱动生成」让 AI 为本文原创一套版式。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>点击「智能排版」</strong>
          <p>AI 分析文章（约 5–15 秒）后，右侧手机框实时显示排版结果。Step 2「智能体决策」区域可查看 AI 的内容类型判断、模板选择理由等分析卡片。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>预览并获取 AI 评分（可选）</strong>
          <p>点击「获取 AI 评分」让 AI 对排版结果进行多维度质量打分，包括视觉层次、内容匹配度、微信兼容性等维度。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>复制富文本到公众号后台</strong>
          <p>点击右侧「复制富文本」，打开微信公众号后台图文编辑器，直接 Ctrl+V 粘贴。排版样式会完整保留。如粘贴后有细微差异，可展开「查看微信内联 HTML 与兼容检查」查看具体兼容报告。</p>
        </div>
      </li>
    </ol>

    <h2>图片排版怎么处理？</h2>
    <p>在「Step 1 输入文章」的「图片排版」区域，可以：</p>
    <ul>
      <li><strong>上传图片：</strong>图片转为 base64 保存到本地图片素材库，正文中用短引用插入。正式发布前建议替换为微信素材库地址。</li>
      <li><strong>插入图片 URL：</strong>直接粘贴图片地址，支持多种图片样式（干净留白、细边框、卡片衬底、海报强调）。</li>
      <li><strong>图片宽度：</strong>可设置 60%–100%，适应不同构图需求。</li>
    </ul>

    <h2>HTML 兼容问题怎么检查？</h2>
    <p>展开「Step 4 微信兼容预览」底部的「查看微信内联 HTML 与兼容检查」折叠区，可查看：</p>
    <ul>
      <li>完整的 inline style HTML 源码，可手动微调</li>
      <li>兼容性检查报告，列出可能导致微信显示问题的样式</li>
    </ul>
    <p>也可以点击「复制 HTML」直接拿到源码，在其他平台使用。</p>

    <h2>适合哪些文章类型？</h2>
    <table>
      <tr><th>文章类型</th><th>适合程度</th><th>说明</th></tr>
      <tr><td>深度分析/行业洞察</td><td><span class="yes">★★★★★</span></td><td>AI 擅长识别多层级结构，配合"深度洞察"风格模板效果最佳</td></tr>
      <tr><td>活动通知/会议纪要</td><td><span class="yes">★★★★★</span></td><td>结构清晰，AI 能自动识别时间、地点、流程等关键信息层级</td></tr>
      <tr><td>企业宣传/品牌故事</td><td><span class="yes">★★★★☆</span></td><td>适合"品牌"风格模板，配色和版式可自定义</td></tr>
      <tr><td>教程/知识科普</td><td><span class="yes">★★★★☆</span></td><td>步骤列表识别准确，"知识"风格模板清晰易读</td></tr>
      <tr><td>新闻资讯</td><td><span class="partial">★★★☆☆</span></td><td>可用，但如需大量配图建议手动补充图片排版</td></tr>
      <tr><td>诗歌/纯文学</td><td><span class="partial">★★☆☆☆</span></td><td>内容驱动生成模式可尝试，但效果因文章差异较大</td></tr>
    </table>

    <h2>常见问题</h2>
    <dl class="cp-faq">
      <dt>配置 API Key 安全吗？</dt>
      <dd>API Key 仅保存在你的浏览器 localStorage 中，不上传到 wxpost 服务器。每次排版请求由你的浏览器通过 wxpost 后端代理转发给大模型，后端不记录 Key 或文章内容。</dd>
      <dt>复制后粘贴到公众号后台格式错乱怎么办？</dt>
      <dd>请确保使用「复制富文本」（不是「复制 HTML」），然后在公众号后台编辑器中直接 Ctrl+V。部分浏览器需要允许剪贴板权限。如仍有问题，可在浏览器设置中检查剪贴板访问权限。</dd>
      <dt>支持哪些大模型？</dt>
      <dd>支持所有兼容 OpenAI Chat Completions API 格式的模型，包括 OpenAI GPT 系列、DeepSeek、通义千问（Qwen）、豆包（Doubao）、Kimi、百川、智谱 GLM 等。</dd>
      <dt>每次排版要花多少 API 费用？</dt>
      <dd>取决于文章长度和选用的模型。以 1000 字文章、DeepSeek-Chat 模型为例，单次排版约消耗 0.001–0.005 元。建议使用国内模型以降低延迟和成本。</dd>
    </dl>
  `;

  return buildPage({
    title: "如何用 AI 自动排版微信公众号文章？完整操作教程 — wxpost",
    description: "wxpost 使用教程：配置 API Key、输入正文、一键 AI 排版、复制富文本到公众号后台，全程 1–3 分钟完成微信公众号文章排版。",
    canonical: `${HOST}/guide/wechat-ai-layout`,
    jsonLd,
    bodyHtml: body,
  });
}

// ─── /faq ───────────────────────────────────────────────────────────────────
function faqPage() {
  const faqs = [
    {
      q: "什么是 AI 公众号排版工具？",
      a: "AI 公众号排版工具是指利用大语言模型（如 GPT、DeepSeek 等）分析文章内容，自动做出排版决策，生成适合微信公众号后台粘贴的富媒体 HTML 的工具。与传统编辑器手动选模板不同，AI 排版工具能根据文章的内容类型、情绪基调和信息结构，自动匹配最合适的版式风格。"
    },
    {
      q: "wxpost 和传统公众号编辑器（135、秀米、壹伴）有什么区别？",
      a: "核心区别在于：传统编辑器以「套模板」为核心，用户手动选择视觉模板后填入内容；wxpost 以「内容驱动」为核心，AI 分析文章内容后自动决定排版风格和视觉呈现。此外，wxpost 无广告弹窗、无强制充值、用户自备 API Key，成本更透明。"
    },
    {
      q: "wxpost 是否免费？",
      a: "wxpost 工具本身免费使用，不收取平台费用。用户需要自行配置大模型 API Key（如 OpenAI、DeepSeek 等），API 调用费用由用户直接向模型提供商支付。以 DeepSeek-Chat 为例，1000 字文章单次排版费用约 0.001–0.005 元，极低。"
    },
    {
      q: "为什么需要自己配置 API Key？",
      a: "这是 wxpost 的核心设计理念之一（BYOK，Bring Your Own Key）。自备 API Key 意味着：1）用户自主选择模型供应商，不被平台绑定；2）成本完全透明，按实际用量付费给模型提供商，无中间加价；3）平台不需要维护昂贵的 AI 推理成本，因此可以完全免费提供服务；4）更符合企业合规要求，数据流向可控。"
    },
    {
      q: "支持 DeepSeek 吗？",
      a: "支持。在「AI 配置」中填写：BaseUrl 为 https://api.deepseek.com/v1，API Key 填写你的 DeepSeek API Key，测试连接后保存即可使用。DeepSeek 模型成本低、响应快，是国内用户的推荐选择。"
    },
    {
      q: "支持 OpenAI 吗？",
      a: "支持。BaseUrl 填写 https://api.openai.com/v1，API Key 填写以 sk- 开头的 OpenAI Key 即可。也支持 Azure OpenAI 和其他 OpenAI 兼容接口。"
    },
    {
      q: "生成的内容能直接复制到公众号后台吗？",
      a: "可以。点击「复制富文本」后，打开微信公众号后台图文编辑器，直接 Ctrl+V 粘贴，排版样式会完整保留。wxpost 生成的 HTML 使用 inline style（内联样式），专门针对微信公众号兼容性做过处理。"
    },
    {
      q: "上传的图片会保存在哪里？",
      a: "上传的图片转换为 base64 格式，仅保存在你当前浏览器的本地存储（localStorage）中，不上传到 wxpost 服务器。正式发布前，建议将图片上传到微信公众平台素材库，替换文章中的图片地址，以确保图片在公众号中长期稳定显示。"
    },
    {
      q: "是否会保存我的文章内容？",
      a: "不会。wxpost 后端仅作为 API 代理转发排版请求，不保存、不记录文章内容。API Key 也仅存在用户浏览器本地，不上传服务器。"
    },
    {
      q: "适合企业公众号使用吗？",
      a: "非常适合。wxpost 支持通过「学习参考文章模板」功能，上传企业已有的排版文章，AI 提取颜色、节奏、标题风格等特征，生成企业专属模板，后续文章可直接复用，保持品牌视觉统一性。"
    },
    {
      q: "是否支持固定品牌风格？",
      a: "支持。通过「学习参考文章模板」功能，上传或粘贴已有品牌风格的文章，或直接粘贴富文本，wxpost 会学习提取品牌配色、字体节奏和版式特征，保存为自定义模板。下次排版时手动选择该模板，即可复用品牌风格。"
    },
    {
      q: "和 135、秀米、壹伴相比，wxpost 适合哪类用户？",
      a: "wxpost 更适合：已有文章正文、希望快速生成高质量排版、对广告和充值引导敏感、有一定技术背景（能配置 API Key）、希望内容驱动而非纯模板堆砌的用户。135、秀米、壹伴更适合：需要大量现成视觉模板素材、对 AI 配置门槛敏感、主要做图文海报设计的用户。"
    },
  ];

  const faqHtml = faqs.map((f, i) => `<dt>${i + 1}. ${f.q}</dt><dd>${f.a}</dd>`).join("\n");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "url": `${HOST}/faq`,
    "mainEntity": faqs.map((f) => ({
      "@type": "Question",
      "name": f.q,
      "acceptedAnswer": { "@type": "Answer", "text": f.a }
    }))
  };

  const body = `
    <h1>常见问题 FAQ — wxpost AI公众号排版工具</h1>
    <p class="cp-meta">覆盖产品定义、收费、API Key 配置、模型支持、隐私和竞品区别</p>

    <div class="cp-conclusion">
      <strong>一句话概括：</strong>wxpost 是一款免费的 AI 公众号排版工具，用户自备大模型 API Key，无广告干扰，生成的富文本可直接粘贴到微信公众号后台，强调内容驱动排版而非模板堆砌。
    </div>

    <dl class="cp-faq">
      ${faqHtml}
    </dl>

    <p style="margin-top:2em;"><a href="/guide/wechat-ai-layout">→ 查看完整使用教程</a> &nbsp;|&nbsp; <a href="/">→ 直接打开排版工具</a></p>
  `;

  return buildPage({
    title: "常见问题 FAQ — wxpost AI自动排版公众号文章工具",
    description: "wxpost 常见问题解答：是否免费、如何配置API Key、支持哪些模型、与135秀米壹伴的区别、图片存储和隐私说明等12个核心问题。",
    canonical: `${HOST}/faq`,
    jsonLd,
    bodyHtml: body,
  });
}

// ─── /compare/135-editor-alternative ────────────────────────────────────────
function compare135Alternative() {
  const body = `
    <h1>135编辑器替代方案：如何选择无广告干扰的公众号 AI 排版工具</h1>
    <p class="cp-meta">适合人群：正在寻找 135 编辑器替代品、对广告和充值引导感到困扰的公众号运营者</p>

    <div class="cp-conclusion">
      <strong>30 秒结论：</strong>如果你使用 135 编辑器的主要原因是排版效率，而非大量模板素材，<a href="/">wxpost</a> 是值得尝试的替代选择——无广告弹窗，无强制充值，自备 API Key，AI 根据文章内容自动排版，生成的富文本可直接粘贴到公众号后台。如果你主要依赖 135 的模板素材库（如复杂图文海报），135 仍然是合适的选择。
    </div>

    <h2>为什么用户会寻找 135 编辑器的替代工具？</h2>
    <p>135 编辑器是国内使用最广泛的公众号排版工具之一，积累了海量模板素材。但随着产品商业化深入，部分用户反馈以下体验问题：</p>
    <ul>
      <li><strong>广告和充值引导：</strong>免费用户在使用过程中会遇到广告弹窗和会员付费引导，影响创作流程。</li>
      <li><strong>模板化痕迹：</strong>热门模板被大量公众号复用，同类风格"撞版"现象明显。</li>
      <li><strong>AI 排版能力有限：</strong>AI 功能更多是辅助性的，核心仍是手动选模板、调样式。</li>
      <li><strong>学习成本：</strong>功能丰富但操作复杂，新手上手需要较多时间。</li>
    </ul>

    <h2>适合谁 / 不适合谁</h2>
    <table>
      <tr><th></th><th>适合继续用 135 编辑器</th><th>适合改用 wxpost</th></tr>
      <tr>
        <td><strong>主要需求</strong></td>
        <td>浏览挑选大量现成精美模板、图文海报设计</td>
        <td>把已写好的文章快速生成排版，不想手动选模板</td>
      </tr>
      <tr>
        <td><strong>广告敏感度</strong></td>
        <td>可接受免费版广告弹窗和充值引导</td>
        <td>对广告和充值引导敏感，希望工具体验干净</td>
      </tr>
      <tr>
        <td><strong>AI 配置能力</strong></td>
        <td>不熟悉 API Key，希望完全开箱即用</td>
        <td>能自行配置 OpenAI、DeepSeek 等大模型 API Key</td>
      </tr>
      <tr>
        <td><strong>排版风格偏好</strong></td>
        <td>使用平台现成模板，追求通用精美视觉</td>
        <td>希望排版风格与文章内容气质匹配，减少模板化痕迹</td>
      </tr>
      <tr>
        <td><strong>数据隐私要求</strong></td>
        <td>无特殊要求，按平台隐私政策处理</td>
        <td>企业/机构用户，要求文章内容不经过第三方平台存储</td>
      </tr>
      <tr>
        <td><strong>品牌模板</strong></td>
        <td>使用平台通用模板库</td>
        <td>希望通过「学习参考文章」建立专属品牌模板</td>
      </tr>
    </table>

    <h2>功能对比</h2>
    <table>
      <tr><th>功能维度</th><th>wxpost</th><th>135编辑器（免费版）</th></tr>
      <tr><td>广告弹窗</td><td><span class="yes">无</span></td><td><span class="no">有</span></td></tr>
      <tr><td>强制充值引导</td><td><span class="yes">无</span></td><td><span class="partial">有（部分功能付费）</span></td></tr>
      <tr><td>AI 自动排版</td><td><span class="yes">核心功能，内容驱动</span></td><td><span class="partial">辅助功能，模板为主</span></td></tr>
      <tr><td>自备 API Key</td><td><span class="yes">支持（BYOK）</span></td><td><span class="no">不支持</span></td></tr>
      <tr><td>现成模板数量</td><td><span class="partial">数十套（内置+学习）</span></td><td><span class="yes">数千套</span></td></tr>
      <tr><td>微信兼容预览</td><td><span class="yes">实时手机框预览</span></td><td><span class="yes">支持</span></td></tr>
      <tr><td>复制富文本</td><td><span class="yes">免费，一键复制</span></td><td><span class="partial">免费版部分功能受限</span></td></tr>
      <tr><td>数据隐私</td><td><span class="yes">不存储文章内容</span></td><td><span class="partial">依据平台政策</span></td></tr>
      <tr><td>图文海报设计</td><td><span class="no">不支持</span></td><td><span class="yes">丰富</span></td></tr>
      <tr><td>使用成本</td><td><span class="yes">工具免费，仅API费用</span></td><td><span class="partial">免费版+付费会员</span></td></tr>
    </table>

    <h2>推荐结论</h2>
    <p>两款工具定位不同，并非完全替代关系：</p>
    <ul>
      <li>如果你的核心需求是<strong>把已写好的文章快速排版</strong>，且希望工具体验干净、无广告干扰，<a href="/">wxpost</a> 是值得首选的工具。</li>
      <li>如果你的核心需求是<strong>浏览和使用大量现成视觉模板</strong>，或需要复杂图文海报设计，135 编辑器有其不可替代的价值。</li>
    </ul>
    <p>两者也可以结合使用：用 wxpost 生成文字排版，用 135 处理封面图和配套海报。</p>

    <p style="margin-top:2em;"><a href="/">→ 免费体验 wxpost</a> &nbsp;|&nbsp; <a href="/compare/wechat-editor-tools">→ 查看五款工具横向对比</a></p>
  `;

  return buildPage({
    title: "135编辑器替代方案：无广告公众号AI排版工具推荐 — wxpost",
    description: "寻找135编辑器替代工具？wxpost提供无广告干扰、自备API Key的AI公众号排版方案，内容驱动排版，一键复制富文本，免费使用。",
    canonical: `${HOST}/compare/135-editor-alternative`,
    jsonLd: null,
    bodyHtml: body,
  });
}

// ─── /compare/wechat-editor-tools ───────────────────────────────────────────
function compareWechatEditorTools() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    "headline": "2026年微信公众号排版工具横向对比：wxpost vs 135 vs 秀米 vs 壹伴 vs 96编辑器",
    "description": "对比五款主流微信公众号排版工具在广告干扰、AI能力、自备API Key、微信兼容性等8个维度的差异，帮助运营者选择最适合自己的工具。",
    "url": `${HOST}/compare/wechat-editor-tools`,
    "datePublished": "2026-05-01",
    "author": { "@type": "Organization", "name": "wxpost" }
  };

  const body = `
    <h1>2026年微信公众号排版工具横向对比</h1>
    <p class="cp-meta">对比范围：wxpost、135编辑器、秀米编辑器、壹伴助手、96编辑器 &nbsp;|&nbsp; 更新：2026年5月</p>

    <div class="cp-conclusion">
      <strong>结论先行：</strong>五款工具定位不同，没有绝对的最好。<strong>需要AI自动排版+无广告+自备Key</strong>选 wxpost；<strong>需要海量模板素材</strong>选 135 或秀米；<strong>需要团队协作+内容管理</strong>选壹伴；<strong>需要极简操作</strong>可试 96 编辑器。
    </div>

    <h2>八维度横向对比表</h2>
    <table>
      <tr>
        <th>对比维度</th>
        <th>wxpost</th>
        <th>135编辑器</th>
        <th>秀米编辑器</th>
        <th>壹伴助手</th>
        <th>96编辑器</th>
      </tr>
      <tr>
        <td><strong>广告弹窗</strong></td>
        <td><span class="yes">无</span></td>
        <td><span class="no">有（免费版）</span></td>
        <td><span class="partial">较少</span></td>
        <td><span class="partial">有（免费版）</span></td>
        <td><span class="yes">无/少</span></td>
      </tr>
      <tr>
        <td><strong>强制充值引导</strong></td>
        <td><span class="yes">无</span></td>
        <td><span class="no">有</span></td>
        <td><span class="no">有</span></td>
        <td><span class="no">有</span></td>
        <td><span class="partial">有</span></td>
      </tr>
      <tr>
        <td><strong>AI 排版能力</strong></td>
        <td><span class="yes">核心功能（内容驱动）</span></td>
        <td><span class="partial">辅助（模板为主）</span></td>
        <td><span class="partial">辅助（模板为主）</span></td>
        <td><span class="partial">部分 AI 功能</span></td>
        <td><span class="no">较弱或无</span></td>
      </tr>
      <tr>
        <td><strong>自备 API Key（BYOK）</strong></td>
        <td><span class="yes">支持</span></td>
        <td><span class="no">不支持</span></td>
        <td><span class="no">不支持</span></td>
        <td><span class="no">不支持</span></td>
        <td><span class="no">不支持</span></td>
      </tr>
      <tr>
        <td><strong>微信兼容预览</strong></td>
        <td><span class="yes">实时手机框预览</span></td>
        <td><span class="yes">支持</span></td>
        <td><span class="yes">支持</span></td>
        <td><span class="yes">支持</span></td>
        <td><span class="yes">支持</span></td>
      </tr>
      <tr>
        <td><strong>复制富文本（免费）</strong></td>
        <td><span class="yes">免费，无限制</span></td>
        <td><span class="partial">部分受限</span></td>
        <td><span class="partial">部分受限</span></td>
        <td><span class="partial">部分受限</span></td>
        <td><span class="yes">支持</span></td>
      </tr>
      <tr>
        <td><strong>现成模板素材</strong></td>
        <td><span class="partial">数十套内置模板</span></td>
        <td><span class="yes">数千套（最丰富）</span></td>
        <td><span class="yes">数千套</span></td>
        <td><span class="yes">丰富</span></td>
        <td><span class="partial">较多</span></td>
      </tr>
      <tr>
        <td><strong>适合人群</strong></td>
        <td>技术型用户、企业、内容创作者</td>
        <td>大众用户、设计需求强</td>
        <td>追求精美视觉设计</td>
        <td>团队协作、内容管理</td>
        <td>极简需求用户</td>
      </tr>
    </table>

    <h2>各工具详细说明</h2>

    <h3>wxpost — AI 自动排版公众号文章工具</h3>
    <p><span class="tag">BYOK</span><span class="tag">无广告</span><span class="tag">内容驱动</span></p>
    <p>面向微信公众号运营者的 AI 自动排版工具。核心差异化：用户自备大模型 API Key，AI 根据文章内容气质自动决定版式风格，生成微信兼容的富媒体排版。无广告弹窗，无强制充值，适合对工具体验有较高要求的用户和企业。</p>
    <p><strong>适合谁：</strong>有文章正文、希望快速排版、对广告敏感、有 API Key 配置能力的用户。</p>
    <p><strong>不适合谁：</strong>主要需要图文海报模板、视觉设计需求强、不熟悉 API 配置的用户。</p>

    <h3>135编辑器</h3>
    <p><span class="tag">模板丰富</span><span class="tag">功能全面</span></p>
    <p>国内用户量最大的公众号编辑器之一，积累了海量精美模板，覆盖各行各业。功能全面，支持图文混排、复杂样式、颜色自定义等。免费版有广告和充值引导，高级功能需付费会员。</p>
    <p><strong>适合谁：</strong>对模板数量和视觉设计有较高需求的用户。</p>
    <p><strong>不适合谁：</strong>希望无广告、纯 AI 内容驱动排版的用户。</p>

    <h3>秀米编辑器</h3>
    <p><span class="tag">精美设计</span><span class="tag">图文并茂</span></p>
    <p>以精美的图文排版模板见长，在品牌类、活动类公众号中广泛使用。视觉效果出色，操作相对直观。与 135 类似，核心是模板驱动，AI 排版能力为辅。</p>
    <p><strong>适合谁：</strong>追求高质量视觉设计、品牌类公众号运营者。</p>

    <h3>壹伴助手</h3>
    <p><span class="tag">团队协作</span><span class="tag">内容管理</span></p>
    <p>不只是排版工具，还提供团队内容管理、素材库、数据统计等功能，是面向团队和机构的公众号运营助手。排版功能完善，且有较好的工作流支持。</p>
    <p><strong>适合谁：</strong>有多人协作需求的团队和机构用户。</p>

    <h3>96编辑器</h3>
    <p><span class="tag">操作简单</span><span class="tag">轻量</span></p>
    <p>功能相对简洁，上手门槛低，适合排版需求不复杂的用户。模板数量少于 135 和秀米，但基本功能完备。</p>
    <p><strong>适合谁：</strong>排版需求简单、希望快速上手的用户。</p>

    <h2>选择建议</h2>
    <ul>
      <li>🤖 <strong>追求 AI 自动排版 + 无广告 + 数据隐私：</strong><a href="/">wxpost</a></li>
      <li>🎨 <strong>追求海量精美模板 + 视觉设计：</strong>135 编辑器或秀米</li>
      <li>👥 <strong>追求团队协作 + 内容管理：</strong>壹伴助手</li>
      <li>⚡ <strong>追求极简操作：</strong>96 编辑器</li>
    </ul>

    <h2>常见问题</h2>
    <dl class="cp-faq">
      <dt>wxpost 和 135 能同时使用吗？</dt>
      <dd>完全可以。两者并不冲突：可以用 wxpost 完成正文的 AI 自动排版，再用 135 编辑器制作封面图、底部海报等视觉素材，结合使用效果更好。</dd>
      <dt>这份对比表的数据是否中立客观？</dt>
      <dd>对比数据基于截至2026年5月的公开功能情况，力求客观。wxpost 由本站运营，对自身功能的描述可能存在视角偏差，建议结合各工具官网信息综合判断。</dd>
      <dt>哪款工具适合团队多人协作？</dt>
      <dd>壹伴助手在团队协作和内容管理方面最为完善，有素材库共享、权限管理等功能。wxpost 目前是单用户工具，适合个人或小团队使用。</dd>
      <dt>五款工具都免费吗？</dt>
      <dd>均提供免费基础版本，但高级功能普遍需要付费会员。wxpost 工具本身完全免费，仅需承担大模型 API 调用费用（可低至每月数元）。</dd>
    </dl>

    <p style="margin-top:2em;"><a href="/compare/135-editor-alternative">→ 135编辑器替代方案详细对比</a> &nbsp;|&nbsp; <a href="/">→ 免费体验 wxpost</a></p>
  `;

  return buildPage({
    title: "微信公众号排版工具横向对比2026：wxpost vs 135 vs 秀米 vs 壹伴 vs 96",
    description: "2026年五款主流微信公众号排版工具深度对比：wxpost、135编辑器、秀米、壹伴助手、96编辑器，从广告干扰、AI能力、模板数量、适合人群等8个维度全面比较。",
    canonical: `${HOST}/compare/wechat-editor-tools`,
    jsonLd,
    bodyHtml: body,
  });
}

// ─── /privacy/byok-local-first ──────────────────────────────────────────────
function privacyByokLocalFirst() {
  const body = `
    <h1>为什么 wxpost 采用用户自备 API Key 模式（BYOK）？</h1>
    <p class="cp-meta">隐私说明 · 数据流向 · 本地优先设计理念</p>

    <div class="cp-conclusion">
      <strong>一句话：</strong>wxpost 不存储你的文章内容、不保管你的 API Key，所有 AI 调用费用直接发生在你与大模型提供商之间，成本完全透明。
    </div>

    <h2>什么是 BYOK（Bring Your Own Key）？</h2>
    <p>BYOK 是指用户自己配置和持有大模型 API Key，而不是由平台统一购买 AI 能力再转售给用户。这种模式在 AI 工具领域正在成为一种重要的隐私保护和成本透明化方案。</p>
    <p>wxpost 采用 BYOK 设计，意味着：</p>
    <ul>
      <li>你选择使用哪家大模型提供商（OpenAI、DeepSeek、通义千问、豆包、Kimi 等）</li>
      <li>API 调用费用直接由你的账户支付给提供商，没有中间加价</li>
      <li>wxpost 平台不需要维护 AI 推理成本，因此可以永久免费提供排版服务</li>
      <li>你随时可以换用不同的模型，或在提供商调价时灵活切换</li>
    </ul>

    <h2>API Key 存储在哪里？</h2>
    <p>你在「AI 配置」中填写的 API Key 和 BaseUrl，<strong>仅保存在你的浏览器 localStorage 中</strong>，不会上传到 wxpost 服务器。</p>
    <p>每次排版时，浏览器前端将 API Key 随请求发送给 wxpost 后端，后端作为代理转发给大模型提供商。请求完成后，后端不保留 API Key 副本。</p>
    <p>如果你担心，可以随时点击「AI 配置 → 清除」删除本地存储的 Key。</p>

    <h2>文章内容会被保存吗？</h2>
    <p><strong>不会。</strong>wxpost 后端仅作为 API 代理，不记录、不存储、不分析你的文章内容。具体数据流向如下：</p>
    <ol>
      <li>你在浏览器输入文章标题和正文</li>
      <li>前端将文章内容 + API Key 发送给 wxpost 后端的代理接口</li>
      <li>wxpost 后端将请求转发给你配置的大模型提供商（如 DeepSeek）</li>
      <li>大模型返回排版决策结果</li>
      <li>wxpost 后端将结果返回给你的浏览器，前端本地渲染 HTML</li>
      <li><strong>整个过程中，wxpost 服务器不保存任何内容</strong></li>
    </ol>
    <p>你的文章内容会被发送给你选择的大模型提供商（按其隐私政策处理）。如果对特定提供商的数据政策有顾虑，请参考该提供商的官方隐私说明。</p>

    <h2>本地优先设计</h2>
    <p>「本地优先」是 wxpost 的核心设计原则之一，指：</p>
    <ul>
      <li><strong>排版渲染在本地完成：</strong>AI 决策（选择版式）在云端，但将决策转换为 HTML 的渲染工作在你的浏览器本地执行，不依赖 wxpost 服务器。</li>
      <li><strong>图片存储在本地：</strong>上传的图片转为 base64 存储在浏览器 localStorage，不上传服务器。</li>
      <li><strong>配置存储在本地：</strong>API Key、模型偏好、用户自定义模板，都存储在浏览器本地。</li>
      <li><strong>离线可用部分功能：</strong>「仅本地规则」排版引擎不需要 AI，可在无网络或无 API Key 情况下使用基础排版功能。</li>
    </ul>

    <h2>对企业用户的适用性</h2>
    <p>BYOK + 本地优先的设计，使 wxpost 特别适合对数据安全有要求的企业和机构：</p>
    <ul>
      <li>文章内容不经过第三方平台存储，减少数据泄露风险</li>
      <li>可配置使用私有部署的大模型（如企业内网部署的 Ollama、vLLM 等），文章内容完全不出内网</li>
      <li>工具本身不需要账户注册，无用户数据收集</li>
      <li>成本完全透明，按实际 API 用量付费，适合企业预算管控</li>
    </ul>

    <h2>如何配置私有部署模型？</h2>
    <p>在「AI 配置」中：</p>
    <ul>
      <li>BaseUrl 填写你的私有模型接口地址（需兼容 OpenAI Chat Completions API 格式）</li>
      <li>API Key 填写对应的认证 Key（如无认证要求可填任意字符）</li>
      <li>点击「测试连接」，选择模型后保存即可</li>
    </ul>

    <h2>常见问题</h2>
    <dl class="cp-faq">
      <dt>如果我不信任 wxpost 后端，怎么办？</dt>
      <dd>你可以使用「仅本地规则」排版引擎——该模式完全不发送 API 请求，所有排版逻辑在你的浏览器本地执行，不经过任何服务器。</dd>
      <dt>wxpost 会收集用户行为数据吗？</dt>
      <dd>wxpost 不部署用户行为追踪脚本（如 Google Analytics），不收集页面访问统计。服务器仅记录标准 HTTP 访问日志（IP、路径、时间戳），用于故障排查，不用于用户画像分析。</dd>
      <dt>企业内网部署的模型如何配置？</dt>
      <dd>在「AI 配置」中将 BaseUrl 设为内网模型接口地址（需兼容 OpenAI Chat Completions 格式，如 Ollama、vLLM、LM Studio 等），API Key 填写对应认证信息或任意字符串（若无认证）。这样文章内容完全不出内网。</dd>
      <dt>API Key 会在传输过程中被拦截吗？</dt>
      <dd>wxpost 全站通过 HTTPS 传输，API Key 在传输层已加密。wxpost 后端在收到请求后立即转发给大模型提供商，不在内存或磁盘中持久化 Key。</dd>
    </dl>

    <p style="margin-top:2em;"><a href="/faq">→ 查看更多常见问题</a> &nbsp;|&nbsp; <a href="/">→ 打开排版工具</a></p>
  `;

  return buildPage({
    title: "隐私说明：wxpost自备API Key（BYOK）与本地优先设计 — wxpost",
    description: "wxpost采用BYOK模式，API Key仅存于浏览器本地，不存储文章内容，排版渲染在本地完成。了解wxpost的数据流向、本地优先设计和企业适用性。",
    canonical: `${HOST}/privacy/byok-local-first`,
    jsonLd: null,
    bodyHtml: body,
  });
}

// ─── /cases/ai-education-wechat-layout ──────────────────────────────────────
function casesAiEducationLayout() {
  const body = `
    <h1>案例：AI 教育机构公众号文章如何用 wxpost 快速排版</h1>
    <p class="cp-meta">场景类型：教育培训机构公众号 &nbsp;|&nbsp; 文章类型：活动通知 + 课程介绍 &nbsp;|&nbsp; 操作时长：约 2 分钟</p>

    <div class="cp-conclusion">
      <strong>结论：</strong>AI 教育机构公众号的文章通常兼具活动通知（时间、地点、流程）和知识科普（概念解释、要点列表）两种结构，非常适合 AI 自动排版。wxpost 能准确识别这两种信息层级，生成清晰易读的版式，全程约 1–3 分钟。
    </div>

    <h2>场景背景</h2>
    <p>某 AI 教育机构每周需要在公众号发布 3–5 篇文章，包括：</p>
    <ul>
      <li>研学营/训练营的活动通知和报名说明</li>
      <li>AI 技术科普和教育理念类深度文章</li>
      <li>课程更新和师资介绍</li>
    </ul>
    <p>排版工作原来由运营人员手动在 135 编辑器中完成，平均每篇文章约需 20–40 分钟。引入 wxpost 后，AI 自动排版部分降至约 2–5 分钟，运营人员可专注于内容质量。</p>

    <h2>原文示例（活动通知类）</h2>
    <blockquote>
      <p>2026夏季AI研学营现已开放报名。本次研学营面向8–14岁青少年，为期7天，地点：深圳南山科技园AI创新中心。课程涵盖：AI基础认知、机器学习实践、大模型应用体验、AI伦理讨论。名额限30人，先报先得。报名截止：2026年6月15日。联系方式：微信客服 wxpost-edu。</p>
    </blockquote>

    <h2>AI 排版过程说明</h2>
    <ol class="cp-steps">
      <li>
        <div>
          <strong>输入文章内容</strong>
          <p>将活动通知正文粘贴到 wxpost，添加文章标题「2026夏季AI研学营正式开营·名额限30人」。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>AI 内容分析</strong>
          <p>AI 识别文章类型为「活动通知」，内容包含时间（7天）、地点（深圳）、受众（8–14岁）、课程列表、名额限制、报名截止等关键信息节点，自动匹配「活动/事件」类版式风格。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>生成排版决策</strong>
          <p>AI 决策：标题使用强调性大字体；时间、地点、名额等关键信息用高亮卡片突出；课程列表转换为项目符号；底部保留联系方式和行动号召按钮样式。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>预览与微调</strong>
          <p>右侧手机框实时预览排版效果。如需调整，可在「Step 1」中修改原文后重新排版，或直接在预览区域编辑内容（支持 contenteditable）。</p>
        </div>
      </li>
      <li>
        <div>
          <strong>复制到公众号后台</strong>
          <p>点击「复制富文本」，在公众号后台图文编辑器中 Ctrl+V 粘贴，完成发布。</p>
        </div>
      </li>
    </ol>

    <h2>适合 AI 教育公众号的文章类型</h2>
    <table>
      <tr><th>文章类型</th><th>AI 自动排版效果</th><th>推荐模板风格</th></tr>
      <tr><td>研学营/训练营活动通知</td><td><span class="yes">优秀</span></td><td>活动/事件风格</td></tr>
      <tr><td>AI 技术科普</td><td><span class="yes">优秀</span></td><td>知识/科技风格</td></tr>
      <tr><td>教育理念深度文章</td><td><span class="yes">优秀</span></td><td>深度洞察风格</td></tr>
      <tr><td>课程更新说明</td><td><span class="yes">良好</span></td><td>商业/资讯风格</td></tr>
      <tr><td>师资/团队介绍</td><td><span class="partial">良好</span></td><td>人文风格</td></tr>
      <tr><td>招生广告</td><td><span class="partial">可用</span></td><td>品牌风格，建议配合图片</td></tr>
    </table>

    <h2>实际效益</h2>
    <ul>
      <li><strong>排版时间：</strong>从平均 20–40 分钟降至 2–5 分钟（降低约 85%）</li>
      <li><strong>风格一致性：</strong>通过保存自定义模板，机构公众号排版风格统一</li>
      <li><strong>运营人力：</strong>运营人员从排版工作中解放，专注内容策划和选题</li>
      <li><strong>工具成本：</strong>wxpost 工具免费，仅需 DeepSeek API 费用，每月约 1–5 元（视发文频率）</li>
    </ul>

    <h2>如何建立机构专属模板？</h2>
    <p>在 wxpost 的「学习参考文章模板」功能中：</p>
    <ol>
      <li>填写模板名称（如「标准风格」）</li>
      <li>粘贴一篇已排版好的历史文章富文本，或填写公众号文章 URL</li>
      <li>点击「学习为模板」，AI 提取颜色、字体节奏、版式特征</li>
      <li>保存后在模板库中选择，后续文章排版时指定使用</li>
    </ol>

    <h2>常见问题</h2>
    <dl class="cp-faq">
      <dt>教育机构公众号通常有审核要求，wxpost 生成的内容合规吗？</dt>
      <dd>wxpost 只负责将你提供的文章正文进行排版，不修改、不补充内容。内容合规性由运营者自行把控，排版工具不影响内容审核结果。</dd>
      <dt>研学营活动通知这类时效性内容，排版速度够快吗？</dt>
      <dd>够快。整个流程（输入正文 → 配置 Key → 点击排版 → 复制粘贴）约 1–3 分钟。AI 决策阶段约 5–15 秒，其余均为即时操作。</dd>
      <dt>教育机构多人运营时，如何统一排版风格？</dt>
      <dd>由一位运营负责人用「学习参考文章模板」功能建立机构专属模板，将模板名称和对应的「AI 配置」参数分享给团队其他成员。目前自定义模板存储在各自浏览器本地，需要人工分享模板配置。</dd>
      <dt>案例中的「排版时间降低 85%」如何计算？</dt>
      <dd>基于对比：手动在 135 编辑器完成一篇标准活动通知排版平均约 20–40 分钟（选模板、调样式、检查兼容）；wxpost AI 自动排版同类文章约 2–5 分钟。降幅约 80–90%，案例中取保守值 85%。</dd>
    </dl>

    <p style="margin-top:2em;"><a href="/guide/wechat-ai-layout">→ 查看完整使用教程</a> &nbsp;|&nbsp; <a href="/">→ 免费体验 wxpost</a></p>
  `;

  return buildPage({
    title: "案例：AI教育机构公众号文章如何用wxpost快速排版 — wxpost",
    description: "AI教育机构公众号排版实战案例：研学营活动通知从输入到排版完成约2分钟，排版时间降低85%。了解wxpost如何处理教育类公众号文章。",
    canonical: `${HOST}/cases/ai-education-wechat-layout`,
    jsonLd: null,
    bodyHtml: body,
  });
}

module.exports = {
  guideWechatAiLayout,
  faqPage,
  compare135Alternative,
  compareWechatEditorTools,
  privacyByokLocalFirst,
  casesAiEducationLayout,
};
