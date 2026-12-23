// Pure, synchronous matching. No network calls, storage or DOM access.
(() => {
  'use strict';
  const labels = { ai: 'AI 应用开发', agent: 'Agent 开发', llm: '大模型应用开发' };
  const norm = s => String(s ?? '').normalize('NFKC').toLowerCase().trim();
  const compact = s => norm(s).replace(/\s+/g, '');
  const split = s => norm(s).split(/[,、;\n]+/).map(compact).filter(Boolean);
  const empty = v => v == null || (typeof v === 'string' && !v.trim());
  const hasDev = s => /开发|研发|全栈|工程师|程序员|\b(?:developers?|engineers?|engineering|programmers?|full[\s-]?stack)\b/.test(s);
  const unrelated = /销售|售前|售后|商务拓展|产品经理|产品专员|产品运营|产品负责人|项目经理|运营专员|运营经理|培训师|讲师|教师|老师|教研|助教|课程顾问|标注员|设计师|测试工程师|运维工程师|技术支持|实施顾问|\b(?:sales|pre[- ]?sales|trainer|instructor|consultant|qa|tester|product manager|project manager|(?:travel|insurance|real estate|customer service) agent)\b/;

  function signals(text) {
    const s = norm(text);
    const t = s.replace(/[\s_-]+/g, '');
    const agent = /智能体|(?:^|[^a-z])(?:(?:multi|ai|llm|multi-ai)[\s_-]*)?agent(?:s|ic)?(?![a-z])/.test(s) || /aiagent|multiagent|agenticai/.test(t);
    const llm = /大(?:语言|多模态)?模型|largelanguagemodel|(?:^|[^a-z])llms?(?![a-z])/.test(s) || /largelanguagemodel|llmapp|llm应用/.test(t);
    const ai = /人工智能|(?:^|[^a-z])(?:gen(?:erative)?[\s-]?)?ai(?:gc)?(?![a-z])/.test(s) || /aiapp|appliedai/.test(t);
    const app = /应用|业务落地|(?:^|[^a-z])rag(?![a-z])|\b(?:apps?|applications?|applied)\b/.test(s) || /aiapp|llmapp/.test(t);
    return { agent, llm, ai, app };
  }

  function role(job, dirs) {
    const title = norm(job.title);
    const t = compact(title);
    const { agent, llm, ai, app } = signals(title);
    const picks = [agent && 'agent', llm && app && 'llm', ai && app && 'ai'].filter(Boolean);
    const dir = picks.find(id => dirs.includes(id)) || '';
    const result = (status, reason) => ({ status, reason, dir });
    if (!dirs.length) return result('skip', '未选择目标岗位方向');
    if (unrelated.test(t) || unrelated.test(title) || (!hasDev(title) && /客服|运营|培训|标注/.test(t)))
      return result('skip', '职位名称显示为非目标岗位');
    if (/算法|模型训练|模型预训练|研究员|科学家|模型微调|算法研究|基础模型|(?:^|[^a-z])(?:researcher|scientist|algorithm)\b/.test(title)) {
      return dir ? result('review', '岗位涉及算法或研究，需核实应用开发职责')
        : result('skip', '偏算法或模型研究');
    }
    if (dir && hasDev(title)) {
      if (/顾问|解决方案|产品|架构师|实施工程师|技术经理|培训|测试|运维|ai辅助|辅助编程|\b(?:solutions?|architect|support|training|test)\b/.test(title))
        return result('review', '可能兼有非开发职责');
      return result('match', labels[dir] + '，符合筛选条件');
    }
    if (picks.length && !dir) return result('skip', '不在已选岗位方向中');
    if (dir || (llm && dirs.includes('llm')) || (ai && dirs.includes('ai')))
      return result('review', '职位名称未明确应用开发职责');
    if (!title || hasDev(title)) {
      const detail = signals([title, job.tags, job.description].join(' '));
      if ((detail.agent && dirs.includes('agent')) || (detail.llm && dirs.includes('llm')) ||
          (detail.ai && detail.app && dirs.includes('ai')) || (dirs.includes('llm') && /\brag\b/.test(title)))
        return result('review', '需核实岗位的主要开发方向');
    }
    return result('skip', '未识别到目标开发方向');
  }

  function locationIssue(city, choices) {
    const wanted = split(choices).map(s => s.replace(/市$/, ''));
    if (!wanted.length) return;
    const s = norm(city).replace(/^.*?省[·•\s-]*/, '');
    if (!s || /不限|全国|远程|待定|未知|面议|[,、/]|^[-—]+$/.test(s)) return ['review', '工作城市需确认'];
    const first = s.split(/[·•\s-]/)[0].replace(/市$/, '');
    if (wanted.includes(first)) return;
    // District without separator or province prefix without "省" is ambiguous.
    if (wanted.some(c => first.includes(c) || s.split(/[·•\s-]/).includes(c)))
      return ['review', '请核实具体工作城市'];
    return ['skip', '工作城市不符'];
  }

  const ranges = s => compact(s).replace(/[—–−~至到]/g, '-');
  function salaryIssue(value, minK) {
    if (!Number(minK)) return;
    const s = ranges(value);
    const unclear = ['review', '需确认税前月薪'];
    if (!s || /面议|年薪|日薪|时薪|周薪|\/(?:年|天|日|小时|时|周)|每(?:年|天|日|小时|周)|提成|综合薪资/.test(s)) return unclear;
    const monthly = s.replace(/^月薪[:]?/, '').replace(/(?:[·•*x×]?\d+(?:\.\d+)?薪)$/, '').replace(/\/月$/, '');
    const m = monthly.match(/^(\d+(?:\.\d+)?)(万|w|千|k|元)?(?:-(\d+(?:\.\d+)?)(万|w|千|k|元)?)?(?:元)?(以上|以下|起|\+)?$/);
    if (!m) return unclear;
    function asK(v, u) {
      if (u === '万' || u === 'w') return Number(v) * 10;
      if (u === '千' || u === 'k') return Number(v);
      if (u === '元' || Number(v) >= 1000) return Number(v) / 1000;
      return NaN;
    }
    const lower = asK(m[1], m[2] || m[4]);
    const upper = m[3] ? asK(m[3], m[4] || m[2]) : lower;
    if (!Number.isFinite(lower + upper) || lower > upper) return unclear;
    if (upper < minK && !['以上', '起', '+'].includes(m[5])) return ['skip', '月薪上限低于期望'];
    if (lower < minK || m[5] === '以下') return ['review', '月薪下限未达到或未明确满足期望'];
  }

  function experienceIssue(value, years) {
    if (empty(years)) return;
    const s = ranges(value).replace(/[一二三四五六七八九十]/g, x => String('〇一二三四五六七八九十'.indexOf(x)));
    if (/^(?:工作)?(?:经验|工作年限)?不限(?:经验|工作经验)?$|^无经验要求$/.test(s)) return;
    const m = s.match(/(?:^|[^\d.])(\d+)(?:年?-(\d+))?年(及以上|以上|及以下|以下|以内|\+)?/);
    if (!m) return ['review', '需确认工作年限要求'];
    const maxOnly = /以下|以内/.test(m[3]);
    const lower = maxOnly ? 0 : Number(m[1]);
    const upper = maxOnly ? Number(m[1]) : m[2] ? Number(m[2]) : Infinity;
    if (lower > upper) return ['review', '需核实工作年限范围'];
    if (years < lower) return ['skip', '工作经验不足' + lower + '年'];
    if (years > upper) return ['review', '工作经验超出招聘年限范围'];
  }

  function degreeIssue(value, degree) {
    if (empty(degree) || /不限/.test(degree)) return;
    const s = compact(value);
    if (/^(?:学历)?不限(?:学历)?$|^无学历要求$/.test(s)) return;
    const levels = [/初中/, /中专|中技|高中|职高/, /大专|专科|高职/, /本科|学士/, /硕士|研究生/, /博士/];
    const rank = x => levels.findLastIndex(re => re.test(x));
    const required = rank(s);
    const actual = rank(degree);
    if (required < 0 || actual < 0 || /以下|优先|或|及其|可放宽/.test(s)) return ['review', '需核实学历要求'];
    if (required > actual) return ['skip', '学历低于岗位要求'];
    if (/全日制|统招|985|211|双一流/.test(s)) return ['review', '需核实额外学历条件'];
  }

  function constraints(job,settings) {
    const haystack = [job.title, job.company, job.tags, job.description].map(compact);
    const hit = split(settings.exclude).find(keyword => haystack.some(field => field.includes(keyword)));
    if (hit) return ['skip', '命中排除词“' + hit + '”'];
    const issues = [
      locationIssue(job.city, settings.cities),
      salaryIssue(job.salary, settings.minK),
      experienceIssue(job.experience, settings.years),
      degreeIssue(job.education, settings.degree)
    ].filter(Boolean);
    return issues.find(([status]) => status === 'skip') || issues[0];
  }
  function evaluate(job = {}, settings = {}) {
    const result = role(job, Array.isArray(settings.dirs) ? settings.dirs : Object.keys(labels));
    if (result.status === 'skip') return result;
    const issue = constraints(job,settings);
    return issue ? { status: issue[0], reason: issue[1], dir: result.dir } : result;
  }
  const api = Object.freeze({ evaluate, constraints });
  globalThis.MatchKit = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

// Bundle profile matching for the dashboard and isolated page context.
(() => {
  "use strict";
  // Profile evidence is local. Only the skills and work domains are included.
  const groups=[
    ["检索问答",/RAG(?![a-z])|检索增强|智能问答|企业(?:级|私有)?知识库|知识库(?:问答|检索|系统|构建)|向量检索|混合检索|多路召回|语义检索|文档问答/i],
    ["智能体编排",/智能体|(?:\b|AI|multi)agents?\b|langgraph|智能客服|工具调用|function[\s_-]*call|多轮对话|工作流编排|(?:^|[^a-z])MCP(?:[^a-z]|$)/i],
    ["智能问数",/智能问数|自然语言(?:查询|查数|转SQL)|(?:NL|text)[\s-]*(?:2|to)[\s-]*sql|chatbi|数据分析智能体/i],
    ["大模型应用",/大模型(?:应用|落地|接口|调用|接入|集成|服务)|LLM\s*(?:应用|集成|调用|API|接入)|提示词工程|prompt\s*engineering|LangChain|大模型.*(?:问答|业务系统|工作流)/i]
  ];
  const tech=[
    ["Python",/python/i],["FastAPI",/fastapi/i],["LangGraph",/langgraph/i],["LangChain",/langchain/i],
    ["RAG",/(?:^|[^a-z])rag(?![a-z])|检索增强|知识库问答/i],["NL2SQL",/(?:nl|text)[\s-]*(?:2|to)[\s-]*sql|智能问数|自然语言查[询数]/i],
    ["MCP",/\bmcp\b|模型上下文协议/i],["多智能体",/多智能体|多\s*agent|multi[\s-]*agent/i],
    ["工具调用",/function[\s_-]*calling|tool[\s_-]*call|工具调用/i],["Milvus",/milvus/i],
    ["Qdrant",/qdrant/i],["Elasticsearch",/elasticsearch/i],["SSE",/\bsse\b/i],["评测",/评测|评估体系/i]
  ];
  const general=/开发|研发|工程师|developer|engineer/i;
  const focus=/大模型|知识库|RAG\b|LLM|AI|人工智能|智能问答|智能客服|智能问数|智能体|agent|nl2sql|text2sql|langchain|langgraph/i;
  const special=/产品经理|运营|销售|售前|售后|客服专员|讲师|培训师|教师|助教|标注|测试工程师|算法研究|研究员|预训练|模型训练|运维|实施|咨询顾问|项目经理|数据分析师|技术支持|硬件|嵌入式|前端开发|前端工程师|架构师|总监|经理|负责人|科学家|consultant|sales|trainer|manager|architect|researcher/i;
  const nonfull=/兼职|非全职|实习|在校生|暑期工|小时工|日结|校招|应届生|校园招聘|限应届|internship|\bpart[\s-]?time\b/i;
  function evaluate(raw,cfg){
    const job={...raw,city:String(raw.city||"").trim().replace(/^[【\[（(]|[】\]）)]$/g,"").replace(/^(?:浙江|江苏)省?[·•\s-]*/,""),
      experience:String(raw.experience||"").replace(/^(?:无需工作经验|工作经验不限|无需经验)$/,"经验不限")};
    const title=job.title||"",desc=(job.description||"").trim(),short=[title,job.experience,job.tags].join(" ");
    const body=short+" "+desc;
    const skills=tech.filter(([,r])=>r.test(body)).map(([name])=>name);
    const domains=groups.filter(([,r])=>r.test(desc)).map(([name])=>name);
    const stack=/python|fastapi/i.test(desc);
    const targeted=MatchKit.evaluate(job,cfg);
    const format=(status,reason,inspect=false,score=0)=>({status,reason,skills,domains,score,inspect,dir:targeted.dir});
    const review=s=>format("review",s);
    const skip=s=>format("skip",s);
    if(nonfull.test(short)||/(?:招聘类型|岗位性质|工作性质|职位类型|用工性质)[：:\s]{0,4}(?:实习|兼职|非全职)|每周[到出]勤.{0,5}天.*实习|只招应届|仅限应届|限招应届|限应届|实习岗位|兼职岗位/.test(desc))return skip("仅考虑全职社招");
    if(!job.id||!title.trim())return review("职位标识不全");
    if((/算法/.test(title)&&!targeted.dir)||special.test(title)||targeted.reason==="职位名称显示为非目标岗位")return skip("岗位主职能不属于目标开发方向");
    if(!cfg.dirs?.length)return skip("未选择目标方向");
    const explicit=!!targeted.dir&&general.test(title);
    const candidate=general.test(title)&&(focus.test(title+" "+job.tags)||/python|后端/i.test(title));
    if(!explicit&&!candidate)return format(targeted.status==="match"?"review":targeted.status,targeted.reason);
    if(!explicit&&targeted.reason==="不在已选岗位方向中")return skip(targeted.reason);
    if(!job.company?.trim())return review("公司名称不完整");
    // Classify mandatory fields independently from job title and description.
    const issue=MatchKit.constraints(job,cfg);
    if(issue){
      const [status,reason]=issue;
      const incomplete=!desc&&status==="review"&&(!job.city||!job.experience||!job.education||cfg.minK&&!job.salary);
      return format(status,reason,!!incomplete);
    }
    if(!desc)return format(explicit?"match":"review",explicit?"方向符合，需核对详情":"可能涉及 AI 应用，自动核对详情",true);
    if(/(?:必须|要求|仅限|限).{0,8}(?:硕士|博士)|(?:计算机|相关专业|理工科)?(?:硕士|博士)(?:及以上|以上|起步|起招)|研究生及以上/.test(desc))return review("需要核对研究生学历要求");
    if(/(?:仅限|必须|要求).{0,8}(?:硕士|博士|985|211|双一流)|(?:硕士|博士)(?:研究生)?(?:及以上|以上)学历|(?:统招|全日制)本科(?:及以上|以上|毕业|学历)/.test(desc))
      return review("职位描述另有学历要求");
    const years=[...desc.matchAll(/(?:^|[^\d.\-–~至到])(\d{1,2}|[一二三四五六七八九十])\s*(?:年(?:及)?以上|\+\s*年|[-~至]\s*\d+年).{0,14}(?:经验|开发|工作)/g)];
    if(years.some(m=>(Number(m[1])||"〇一二三四五六七八九十".indexOf(m[1]))>Number(cfg.years)))return review("详情要求的工作年限可能超过你的经验");
    if(/(?:须|必须|硬性要求|要求|精通|熟练掌握|主力语言|主要使用|核心技术栈)[：:\s]*(?:精通|掌握|熟练使用|熟悉)?\s*(?:java(?!script)|golang|c\+\+|c#|rust|\.net)|(?:java(?!script)|golang|c\+\+|c#|rust).{0,8}(?:为主|必备|是硬性要求)/i.test(desc)&&!/(?:或|任选|任一|\/)\s*python|python.{0,20}(?:任一|任选|其中一|一种|或)/i.test(desc))
      return review("核心语言可能不符合 Python 后端经历");
    if(/(?:主导|负责|专注于|主要从事).{0,12}(?:模型预训练|大模型预训练|底层算子|模型训练框架|推理引擎优化|算法研究|数据标注|课程销售|教学培训|市场销售)/.test(desc)||
       /算法|研究|训练|解决方案|产品|顾问|技术经理|培训|测试|辅助编程/i.test(title))
      return review("可能偏训练、算法或非开发职责");
    const deep=/(?:RAG\b|知识库问答|企业(?:级|私有)?知识库|多路召回|混合检索|检索增强|langchain|langgraph|工具调用|function[\s_-]*calling|多智能体|智能问数|NL2SQL|text2sql|MCP\b)/i.test(desc);
    if(!explicit){
      const enabled=cfg.dirs.some(d=>d==="agent"?/agent|智能体|智能客服|工具调用/i.test(desc):d==="llm"?/大模型|llm|RAG\b|检索增强/i.test(desc):/AI应用|人工智能|智能问答|知识库|智能问数|大模型|LLM/i.test(desc));
      const duties=/(?:负责|主导|参与|设计|构建|搭建|实现|研发|开发|建设|落地).{0,32}(?:RAG\b|大模型应用|智能体|agent|智能问数|知识库问答|NL2SQL|多路召回|检索增强)|(?:RAG\b|智能体|agent|大模型应用|智能问数|知识库问答|NL2SQL|检索增强).{0,18}(?:开发|搭建|设计|落地|研发|建设)/i.test(desc);
      if((/^AI\s*工程师$/i.test(title)&&!/(?:负责|主导|参与|研发|开发|搭建|建设)/.test(desc))||!enabled||!duties||!deep||(!stack&&domains.length<2))return review("泛开发岗，缺少 AI 应用主职责或技术依据");
    }
    if(!domains.length && !(explicit&&stack&&/AI\s*应用|人工智能应用|智能问答|自然语言处理|向量数据库|大语言模型|LLM|大模型|FastAPI/i.test(desc)))return review("详情没有足够的相关技术或项目证据");
    if(!deep&&!stack&&domains.length<2)return review("仅方向相似，未找到足够的技术交集");
    if(/(?:必须|只招|仅限|要求|专职).{0,8}(?:驻场销售|电话销售|授课|招生)|(?:不涉及|无需|不做|非)(?:任何)?(?:开发|编程|代码|技术研发)/.test(desc))
      return review("主要职责可能不涉及开发");
    const score=(explicit?4:2)+(deep?4:0)+Math.min(3,domains.length)+(stack?2:0)+Math.min(4,skills.length);
    const reason=[explicit?"开发方向一致":"职责明确涉及 AI 应用",...domains.slice(0,3),stack?"Python 后端":""].filter(Boolean).join(" · ");
    return format("match",reason,true,score);
  }
  globalThis.JobFit=Object.freeze({evaluate});
})();
