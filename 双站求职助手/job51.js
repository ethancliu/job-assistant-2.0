/* 51job desktop adapter. Only reads public job cards, vacancy pages and application receipts. */
(() => {
  'use strict';
  const area = { 上海:'020000', 杭州:'080200', 苏州:'070300' };
  const web = 'https://we.51job.com', jobs = 'https://jobs.51job.com';
  function safe(url) {
    try {
      const u = new URL(url);
      return !u.username && !u.password && [web,jobs].includes(u.origin) ? u : null;
    } catch { return null; }
  }
  function search(city,keyword) {
    if (!Object.hasOwn(area,city)) throw new Error('前程无忧未配置该城市');
    const u=new URL('/pc/search',web);
    u.searchParams.set('keyword',String(keyword));
    u.searchParams.set('jobArea',area[city]);
    return u.href;
  }
  function isSearch(url) {
    const u=safe(url);
    return u?.origin===web && /^\/pc\/search\/?$/.test(u.pathname);
  }
  const digitId = /^[1-9]\d{4,14}$/;
  function identify(url) {
    const u=safe(url);
    if (!u) return '';
    const re=u.origin===web ? /^\/pc\/job\/(\d+)\/?$/ : /^\/[a-z0-9_-]+\/(\d+)\.html$/i;
    const id=u.pathname.match(re)?.[1];
    return digitId.test(id)?id:'';
  }
  function isReceipt(url,id) {
    const u=safe(url);
    if (u?.origin!==jobs || u.pathname!=='/applysuccess.php' || !digitId.test(id)) return false;
    const ids=[...u.searchParams].filter(([name])=>name.toLowerCase()==='jobid');
    return ids.length===1 && ids[0][1]===String(id);
  }
  const clean=s=>String(s??'').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim();
  const key=s=>clean(s).normalize('NFKC').toLowerCase().replace(/\s/g,'');
  const text=e=>clean(e?.innerText??e?.textContent);
  const visible=e=>{
    if(!e || !e.isConnected || !e.getClientRects().length || e.closest('[hidden],[inert],[aria-hidden="true"]'))return false;
    if(e.checkVisibility)return e.checkVisibility({opacityProperty:true,visibilityProperty:true});
    const style=getComputedStyle(e);
    return style.display!=='none' && style.visibility!=='hidden' && style.opacity!=='0';
  };
  const enabled=e=>visible(e) && !e.closest('[disabled],[aria-disabled="true"],.disabled,.is-disabled,.is-loading,.loading') && getComputedStyle(e).pointerEvents!=='none';
  const all=(root,sel)=>Array.from(root.querySelectorAll(sel)).filter(visible);
  const cards='.joblist-item,.joblist-item-job,.job-list-item,.sensors_jp_list,.j_joblist .e';
  const searchCards=cards+',.joblist .job-item,.joblist article,.joblist [role="listitem"],.joblist [sensorsname="JobShortExposure"][sensorsdata]';
  const recommendations='.job-list-one,.recommend,.recommends,.job-recommend,.job-recommend-list,.related-jobs,.similar-jobs,.joblist-recommend';
  const unrelated='.recommend,.recommends,.related-jobs,.similar-jobs,.job-recommend,.job-recommend-list,.recommend-job,.recommend-list,.job-list-recommend,.similar-job,.joblist-recommend,.job-list,.job-list-box,'+cards;
  const dialogs='[role="dialog"],[aria-modal="true"],.el-dialog,.el-message-box,.van-dialog,.ant-modal,.dialog,.dialog-box,.dialog-content,.modal-content,.popup-box,.pop-box,.layer-box,.layui-layer,.apply-dialog,.apply-confirm,.resume-dialog,.resume-select,.pop-apply,.login-dialog,.login-modal';
  const alerts='[role="alert"],[role="status"],.el-message,.ant-message,.toast,.tips-error,.error-page,.apply-result,.apply-success,.delivery-success,.success-msg,.message-box';
  const buttons='button,a,[role="button"],input[type="button"],input[type="submit"],.apply,.apply-btn,.btn-apply,.applyBtn,.apply-button,.btn-apply-job,.apply-job,.but_sq,.apply-btn-new,.but_apply,.job-apply,.job-apply-btn,.btn-application,.application-btn,.job-detail-apply,#apply,#applyBtn,.btn';
  const desc='.bmsg.job_msg,.job_msg,.job-description,.job-detail-desc,.job-detail-content,.job-desc,.job-detail-description,.job-detail-jobdesc,.job-detail-intro,.job-description-content,.job-detail .description';
  const label=e=>key(e.matches('input')?e.value:text(e));
  function read(root,selectors,attribute=false,exclude='') {
    for (const css of selectors) {
      for (const el of all(root,css)) {
        if(exclude && el.closest(exclude))continue;
        const content=(attribute && clean(el.getAttribute('title'))) || text(el);
        if(content)return content;
      }
    }
    return '';
  }
  // Tracking attributes are only consulted for the public vacancy fields on the card.
  // Never pass arbitrary page JSON or URL tracking strings to the workbench.
  function cardData(card) {
    const nodes=[card,...all(card,'.joblist-item-job,[sensorsname="JobShortExposure"],.joblist-item-jobname,[data-jobid],[data-job-id]')];
    for (const node of nodes) {
      let data={};
      try {data=JSON.parse(node.getAttribute('sensorsdata')||'{}')||{};}catch{}
      const id=clean(data.jobId ?? node.getAttribute('data-jobid') ?? node.getAttribute('data-job-id'));
      if(!digitId.test(id))continue;
      const field=name=>typeof data[name]==='string'?clean(data[name]):'';
      return {id,title:field('jobTitle'),city:field('jobArea'),salary:field('jobSalary'),experience:field('jobYear'),education:field('jobDegree'),jobHref:field('jobHref'),region:field('hrefAreaPinYin')};
    }
    return {};
  }
  const exp=/^(?:经验不限|工作经验不限|无需经验|无需工作经验|不限经验|无经验要求|在校生|应届(?:生|毕业生)?|在校生\/应届生|(?:经验)?\d+\s*年?(?:\s*[-~～—至]\s*\d+)?\s*年(?:及?以上|及?以下|以内|\+)?(?:工作经验|经验)?)$/;
  const degree=/^(?:学历不限|不限学历|无学历要求|(?:统招|全日制)?(?:初中|高中|中专|中技|大专|专科|本科|硕士|研究生|博士)(?:及?以上|及?以下|学历)?)$/;
  const region=/^(?:上海|杭州|苏州|北京|南京|深圳|广州|宁波|无锡|常州|成都|武汉|西安|济南|天津|重庆|合肥|长沙|青岛|绍兴|嘉兴|南通|昆山|福州|厦门|郑州|全国|异地招聘)(?:市)?(?:[·•\-\s].{1,24})?$/;
  function fields(root,meta={},standalone=false) {
    const skip=standalone?unrelated+','+desc:'';
    const val=(...qs)=>read(root,qs,false,skip);
    const tags=all(root,'.tag,.tags span,.tag-list li,.job-tag,.job-label,.job-tags span,.joblist-item-tag span,.job-attribute,.job-limit span,.job-info span,.job-attributes span,.job-detail-header span,.job-detail-head span,.shrink-0,.job-exp,.job-degree,.education,.experience,.job-experience,.job-education,.work-year,.workYear,.degree,.edu')
      .filter(e=>!skip || !e.closest(skip)).map(text).filter(s=>s && s.length<=50);
    const line=read(root,['.msg.ltype','.ltype','.job-attribute','.job-requirement','.job-info-text'],true,skip);
    const pieces=[...line.split(/[|｜丨]/),...tags,...all(root,'.info .d span,.msg.ltype span').map(text)].map(clean).filter(Boolean);
    const tokens=[...pieces,...pieces.flatMap(s=>s.split(/[丨|｜·•]/).map(clean))];
    const experience=val('.msg.ltype .type_3','.job-experience,.job-exp,.experience,.work-year,.workYear') || tokens.find(s=>exp.test(s)) || meta.experience || '';
    const education=val('.msg.ltype .type_4','.job-education,.job-degree,.education,.degree,.edu') || tokens.find(s=>degree.test(s)) || meta.education || '';
    const city=val('.msg.ltype .type_2','.area .shrink-0','.job-area,.jobarea,.job-location,.job-city,.job-address .city,.jobArea,.workarea,.work-area,.area,.city') ||
      pieces.find(s=>region.test(s)) || meta.city || '';
    const salary=val('.sal,.job-salary,.salary,.jobSalary,.salary-text','.cn strong','.job-detail-header strong') || meta.salary || '';
    return {city,salary,experience:/^无需(?:工作)?经验$/.test(experience)?'经验不限':experience,education,tags:[...new Set(pieces)].join(' ')};
  }
  function searchRoot() {
    return all(document,'.j_result .leftbox')[0] || document;
  }
  function resultCards(root=searchRoot()) {
    const candidates=all(root,searchCards).filter(el=>!el.closest(recommendations+','+dialogs));
    const candidateSet=new Set(candidates);
    return candidates.filter(el=>!candidateSet.has(el.parentElement?.closest(searchCards)));
  }
  function listState() {
    const root=searchRoot();
    const loadingReason='前程无忧搜索页仍在加载。请切回该标签页，等职位列表显示后重试。';
    const app=document.querySelector('#app');
    if(all(root,'.joblist .skeleton,.joblist[aria-busy="true"],.j_joblist[aria-busy="true"]').some(el=>!el.closest(recommendations)) ||
      app && !app.children.length && !text(app)){
      return {empty:false,loading:true,reason:loadingReason};
    }
    const noJobs=all(root,'.j_nolist,.table_nolist').some(el=>!el.closest(recommendations) &&
      /没有找到|暂无|没有符合条件|未找到|没有搜索到|没有搜到|没有匹配/.test(text(el)));
    if(noJobs)return {empty:true,loading:false};
    const count=resultCards(root).length;
    return {empty:false,loading:false,reason:count
      ?'前程无忧显示了 '+count+' 张职位卡片，但无法核对职位编号、名称或公司。'
      :'前程无忧搜索页未显示职位列表。请切回该标签页，等网页显示职位后重试。'};
  }
  function list() {
    if(!isSearch(location.href))return [];
    const result=new Map();
    for(const root of resultCards()) {
      const data=cardData(root);
      const links=all(root,'a[href]').map(a=>{try{return new URL(a.getAttribute('href'),location.href);}catch{return null;}})
        .filter(u=>u && identify(u.href));
      const id=data.id || (links.length && identify(links[0].href));
      if(!id || links.some(u=>identify(u.href)!==id) || result.has(id))continue;
      const title=read(root,['.jname','.job-name,.job-title','.joblist-item-jobname [title]','.joblist-item-jobname','.t1 a'],true) || data.title;
      const company=read(root,['.cname','.company-name,.companyName','.comp .name','.comp','.t2 a'],true);
      if(!title || title.length>150 || !company || company.length>160)continue;
      const direct=links.find(u=>u.origin===jobs) || (identify(data.jobHref)===id&&safe(data.jobHref)?.origin===jobs?safe(data.jobHref):null);
      const employer=all(root,'a.cname[href],a.comp[href],a[href*="/co"]').map(a=>safe(a.href)).find(u=>u?.origin===jobs && /^\/[a-z0-9_-]+\/co[\w-]+\.html$/i.test(u.pathname));
      const route=/^[a-z0-9_-]{1,60}$/i.test(data.region||'')?data.region:employer?.pathname.split('/')[1]||'all';
      const url=direct?direct.origin+direct.pathname:jobs+'/'+route+'/'+id+'.html';
      result.set(id,{id,title,company,...fields(root,data),description:'',url});
    }
    return [...result.values()];
  }
  const applyText=/^(?:申请职位|申请该职位|立即申请(?:该职位)?|立刻申请|马上申请|立即投递(?:简历)?|投递简历|投简历|投递|申请)$/;
  const appliedText=/^(?:已申请(?:该职位|职位)?|已投递(?:简历|该职位)?|简历已投递|已投过|申请成功|投递成功|已成功投递)(?:[,。]?查看(?:投递|申请)?(?:记录|进度))?$/;
  const uniqueControls=(root,keep)=>{
    const nodes=all(root,buttons).filter(keep);
    return nodes.filter(e=>!nodes.some(child=>e!==child && e.contains(child)));
  };
  function approvedTarget(button) {
    const a=button.closest('a[href]');
    const raw=clean(a?.getAttribute('href'));
    if (raw && !/^#(?:$|apply$)|^javascript:\s*(?:void\s*\(\s*0\s*\)\s*)?;?$/i.test(raw))return false;
    if(button.closest('form[action]')||button.hasAttribute('formaction'))return false;
    return true;
  }
  function detail(expected) {
    if(!expected?.id || identify(location.href)!==expected.id || !expected.title || !expected.company)return null;
    const headSelectors=['.tHeader.tHjob','.tHeader','.job-detail-header','.job-detail-head','.job-detail-top','.job-header','.job-banner','.job-head','.job-top','.job-info-header','.job-detail .job-info'];
    const titleSelectors=['h1','.jname','.job-title','.job-name','.job-detail-name','.job-detail-title'];
    let head;
    for (const selector of headSelectors) {
      head=all(document,selector).find(node=>!node.closest(unrelated) && key(read(node,titleSelectors,true,unrelated))===key(expected.title));
      if(head)break;
    }
    if(!head) {
      const matches=all(document,'h1').filter(e=>!e.closest(unrelated+','+dialogs) && key(text(e))===key(expected.title));
      if(matches.length!==1)return null;
      head=matches[0].closest('header,section,.job-detail,.job-info,.jobDetail,.job-detail-container,.cn') || matches[0].parentElement;
    }
    const companySelectors=['.corp-card .com_name p[title]','.corp-card .com_name','.cname a','.cname','.company-name','.companyName','.company-info .name','.company-title a','.com-name','.com_name','a[href*="/all/co"]'];
    const company=read(head,companySelectors,true,unrelated)||read(document,companySelectors,true,unrelated+','+dialogs+','+desc);
    if(!company || key(company)!==key(expected.company))return null;
    const description=read(document,['.bmsg.job_msg','.job_msg','.job-description','.job-detail-desc','.job-desc','.job-detail-description',desc],false,unrelated+','+dialogs);
    if(!description)return null;
    const job={...expected,description};
    const got=fields(head,{},true);
    for(const field of ['city','salary','experience','education'])if(got[field])job[field]=got[field];
    job.tags=[...new Set([job.tags,got.tags].filter(Boolean))].join(' ');
    const candidates=uniqueControls(document,e=>!e.closest(unrelated+','+dialogs+','+desc+',footer,.footer') &&
      (head.contains(e) || !!e.closest('.job-actions,.job-detail-action,.job-detail-btn,.job-detail-buttons,.job-btns,.apply-box,.apply-container,.btn-apply-job,.apply-button,.apply-btn,.job-apply,#apply,#applyBtn,.but_sq')) &&
      (applyText.test(label(e)) || appliedText.test(label(e))));
    const applied=candidates.some(el=>appliedText.test(label(el))) || !!all(head,'.apply-status,.apply-state,.applied').find(el=>appliedText.test(label(el)));
    const button=!applied && candidates.length===1 && enabled(candidates[0]) && approvedTarget(candidates[0]) &&
      (!digitId.test(candidates[0].id)||candidates[0].id===expected.id) ? candidates[0] : null;
    return {job,button,applied};
  }
  function interruptions(){
    if(!document.querySelector('#app') && document.querySelector('meta[name="aliyun_waf_aa"]') && document.querySelector('textarea#renderData'))
      return '前程无忧返回访问验证页，请切回网页按提示完成验证后重试';
    if(/为了更好的访问体验，请进行验证|请完成安全验证|请完成以下验证/.test(document.body?.innerText?.slice(0,800)||''))return '前程无忧要求页面验证，请在网站完成后再运行';
    const path=location.pathname;
    if(/login|captcha|verify|security.check/i.test(path)||/账号登录|用户登录|安全验证|身份验证|访问异常/.test(document.title))return '前程无忧要求登录或验证';
    if(all(document,'.login-form,.login-box,.login-layer,.login-popup,iframe[src*="login.51job.com"],input[type="password"],.captcha,.verify-wrap,.geetest_panel,.nc-container,iframe[src*="captcha"],iframe[src*="verify"]').length)return '请先在前程无忧完成登录或验证';
    for(const el of all(document,dialogs+','+alerts)){
      const s=key(text(el));
      if(/上限|超限|次数已用完|频繁|验证码|验证身份|滑块|访问受限|安全验证|验证失败|账号异常|登录|请先注册/.test(s))return '前程无忧提示额度、登录或验证限制';
      if(/付费|支付|购买|充值|开通会员|需要授权|请授权|请选择简历|请先完善简历|请上传附件/.test(s))return '前程无忧提示需要人工确认，请在网页核实';
      if(/投递失败|申请失败|无法申请|未成功|不成功|请稍后|网络异常|申请异常|职位已关闭|已下架|已过期|停止招聘|操作受限|禁止操作/.test(s))return '前程无忧提示申请异常，请核实';
    }
    return '';
  }
  function blocked(){
    return interruptions() || (all(document,dialogs).length?'前程无忧有弹窗待处理':'');
  }
  function successText(value) {
    const s=key(value);
    if(/失败|不足|未(?:能|能否|经)?(?:申请|投递|成功)|不成功|是否|成功率|成功后|如何|尚未|待确认|确认申请|确认投递|尚需|[?？]/.test(s))return false;
    return /(?:投递|申请(?:职位)?|简历发送|发送求职申请)(?:已)?成功|已(?:经)?成功(?:投递|申请|发送简历)/.test(s);
  }
  const stop=reason=>({type:'blocked',reason});
  function result(job) {
    const problem=interruptions();
    if(problem)return stop(problem);
    if(isReceipt(location.href,job?.id)){
      const confirmed=[document.title,...all(document,'h1,h2,h3,.success,.success-title,.result-title,.apply-result,.apply-success,.tips,.msg,p,'+alerts).filter(e=>!e.closest(unrelated+',footer')).map(text)].some(successText);
      return {type:confirmed?'sent':'waiting'};
    }
    if(!job?.id || identify(location.href)!==job.id)return stop('前程无忧申请结果与职位编号不符');
    const modals=all(document,dialogs);
    const panels=modals.filter(el=>!modals.some(parent=>parent!==el && parent.contains(el)));
    const seen=detail(job);
    if(panels.length>1)return stop('前程无忧有多个弹窗，请手动核对');
    if(panels.length===1){
      const modal=panels[0],body=key(text(modal));
      if(successText(body))return {type:'sent'};
      const asks=/附件|选择简历|切换简历|更换简历|求职信|英文简历|答题|问题|填写|补充|授权|同意|隐私|推荐|批量|其他职位|其它职位|更多职位|同时投|一键投|购买|会员|支付|充值|开通|校招|投递多个|网申|外部|第三方/;
      if(!seen || seen.applied || asks.test(body) || all(modal,'input:not([type="hidden"]),textarea,select,[role="radio"],[role="checkbox"],[role="combobox"],[contenteditable="true"]').length)
        return stop('请人工处理前程无忧的简历选择或额外请求');
      const confirms=uniqueControls(modal,el=>/^(?:确认投递|确定投递|确认申请|发送求职申请|投递简历|确认|确定)$/.test(label(el)) && enabled(el) && approvedTarget(el));
      if(/默认(?:在线)?简历|当前在线简历/.test(body) && /申请|投递|发送求职/.test(body) &&
        (body.includes(key(job.title)) || /该职位|当前职位|本职位/.test(body)) && confirms.length===1)
        return {type:'confirm',button:confirms[0]};
      return stop('请在前程无忧核对申请确认窗口');
    }
    if(seen?.applied || all(document,alerts).some(e=>!e.closest(unrelated+','+desc) && successText(text(e))))return {type:'sent'};
    return {type:'waiting'};
  }
  function advance() {
    if(!isSearch(location.href) || blocked())return false;
    const card=resultCards().at(-1);
    if(!card)return false;
    card.scrollIntoView({block:'end',behavior:'instant'});
    return true;
  }
  function next() {
    if(!isSearch(location.href) || blocked())return null;
    const candidates=all(document,'.el-pagination .btn-next,.el-pagination-next,.ant-pagination-next button,.pagination .next,.pagination [rel="next"],.paging .next,.page .next,.page-bar .next,.page-wrapper .next,.el-pagination button,.pagination button,.pagination a,.page-bar a,[aria-label="下一页"]');
    const keep=candidates.filter(el=>{
      if(!enabled(el) || el.closest(cards+','+dialogs))return false;
      if(!el.matches('.btn-next,.next,.el-pagination-next,.ant-pagination-next button,[rel="next"],[aria-label="下一页"]') && !/^下一页[>›»]?$/.test(label(el)))return false;
      const href=el.closest('a')?.getAttribute('href');
      if(!href || href==='#'||/^javascript:\s*void\(0\);?$/i.test(href))return true;
      try{return isSearch(new URL(href,location.href).href);}catch{return false;}
    });
    return keep.length===1?keep[0]:null;
  }
  globalThis.Job51=Object.freeze({key:'job51',name:'前程无忧',search,isSearch,identify,isReceipt,list,listState,detail,result,blocked,interruption:interruptions,advance,next});
})();
