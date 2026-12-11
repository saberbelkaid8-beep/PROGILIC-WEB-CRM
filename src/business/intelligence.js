import { clients } from '../state/store.js';
import { getProgramStats } from '../utils/index.js';
import { computeCustomerDimensions, evaluateIssueSla } from './customerHealth.js';
import { isConfirmedClientStatus, isUnconfirmedClientStatus, inspectClientSignals } from './clientStatus.js';

export { computeCustomerDimensions, evaluateIssueSla };

let lastClientsRef = null;
let cachedMaxProgs = 1;
let cachedMaxInsts = 1;
let scoreCache = new WeakMap();
let riskCache = new WeakMap();
let noteCache = new WeakMap();

export function checkCacheValidity() {
  if (clients !== lastClientsRef) {
    lastClientsRef = clients;
    const safeClientsList = Array.isArray(clients) ? clients.filter(x => x && typeof x === 'object') : [];
    cachedMaxProgs = Math.max(...safeClientsList.map(x => (getProgramStats(x) || {}).total || 0), 1);
    cachedMaxInsts = Math.max(...safeClientsList.map(x => (getProgramStats(x) || {}).totalInstalls || 0), 1);
    scoreCache = new WeakMap();
    riskCache = new WeakMap();
    noteCache = new WeakMap();
  }
}

export function scoreColor(s){if(s>=75)return'#10B981';if(s>=50)return'#F59E0B';if(s>=25)return'#F97316';return'#EF4444'}
export function scoreLabel(s){if(s>=75)return'عميل متميز';if(s>=50)return'عميل جيد';if(s>=25)return'يحتاج متابعة';return'متابعة عاجلة'}
export function riskColor(l){return l==='high'?'var(--r)':l==='medium'?'var(--w)':'var(--g)'}
export function riskLabel(l){return l==='high'?'أولوية متابعة':l==='medium'?'تحت المتابعة':'وضع مستقر'}
export function riskBdg(l){return l==='high'?'bdg-r':l==='medium'?'bdg-y':'bdg-g'}

export function computeScore(c){
  if (!c || typeof c !== 'object') {
    return { total: 0, prog: 0, act: 0, iss: 0, req: 0 };
  }
  checkCacheValidity();
  if (scoreCache.has(c)) {
    return scoreCache.get(c);
  }
  if (!c._subcollectionsLoaded && c.score !== undefined) {
    const res = { total: Number(c.score) || 0, prog: 0, act: 0, iss: 0, req: 0 };
    scoreCache.set(c, res);
    return res;
  }
  const ps = getProgramStats(c) || { total: 0, totalInstalls: 0, active: 0, expired: 0 };
  const maxProgs = cachedMaxProgs || 1;
  const maxInst = cachedMaxInsts || 1;
  const progScore = Math.min(35, Math.round(((ps.active || 0) / maxProgs) * 20 + ((ps.totalInstalls || 0) / maxInst) * 15));
  let actScore = 0;
  if (c.lastContact) {
    try {
      const d = Math.floor((Date.now() - new Date(c.lastContact + 'T00:00').getTime()) / 86400000);
      actScore = d < 7 ? 25 : d < 30 ? 18 : d < 60 ? 10 : d < 90 ? 4 : 0;
    } catch {
      actScore = 0;
    }
  }
  const openCnt = (c.issues || []).filter(i => i && (i.status === 'مفتوح' || i.status === 'قيد المعالجة' || i.status === 'جديد')).length;
  const urgCnt = (c.issues || []).filter(i => i && (i.priority === 'عاجل' || i.priority === 'عاجلة') && i.status !== 'محلول' && i.status !== 'مغلق').length;
  const repCnt = (c.issues || []).filter(i => i && (Number(i.repeatCount) || 0) >= 3).length;
  const issScore = Math.max(0, 25 - (openCnt * 4) - (urgCnt * 7) - (repCnt * 3));
  const hiReqs = (c.requirements || []).filter(r => r && r.impact === 'عالي' && r.status !== 'مرفوض').length;
  const reqScore = Math.min(15, hiReqs * 5);

  const dims = computeCustomerDimensions(c, { maxDevicesRef: maxInst });
  const total = Math.min(100, Math.max(0, Number(dims.customerHealth) || 0));
  const res = {
    total,
    prog: progScore,
    act: actScore,
    iss: issScore,
    req: reqScore,
    customerValue: dims.customerValue,
    customerHealth: dims.customerHealth,
    customerRisk: dims.customerRisk,
    riskLevel: dims.riskLevel,
    riskReasons: dims.riskReasons,
    dimensions: dims
  };
  scoreCache.set(c, res);
  return res;
}

export function analyzeRootCause(iss){
  const causes=[];
  if(iss.source==='نظام'){
    if(iss.type==='أداء')causes.push('احتمال وجود استعلام قاعدة بيانات غير محسّن أو عملية ثقيلة في الخلفية');
    else if(iss.type==='خطأ تقني')causes.push('خلل في منطق التطبيق أو تعارض بين وحدات برمجية');
    else causes.push('خلل داخلي في النظام يستدعي مراجعة الكود');
    if(iss.repeatCount>=3)causes.push('التكرار المتعدد يؤكد أن الحل السابق لم يعالج الجذر');
    if(iss.repeatCount>=5)causes.push('🔴 تحذير: تكرار عالٍ جداً — هذا خلل بنيوي');
  }else if(iss.source==='سوء استخدام'){
    causes.push('المستخدم لم يفهم طريقة عمل الميزة بشكل صحيح');
    causes.push('الحل: جلسة تدريب مخصصة أو دليل مبسط مع لقطات شاشة');
  }else if(iss.source==='شبكة'){
    causes.push('ضعف أو انقطاع الاتصال بالإنترنت في بيئة العميل');
    causes.push('الحل المقترح: وضع عمل offline أو تنبيه ذكي عند انقطاع الاتصال');
  }else if(iss.source==='عميل'){
    causes.push('مشكلة في بيئة العميل (جهاز قديم، نظام تشغيل، إعدادات محلية)');
    causes.push('تحقق من مواصفات الجهاز ومتصفح الويب المستخدم');
  }else{
    causes.push('المصدر غير محدد — يحتاج تحقيقاً أعمق مع العميل');
  }
  if(iss.confidence<40)causes.push(`⚠ درجة الثقة في التشخيص منخفضة جداً (${iss.confidence}%) — يستوجب إعادة الفحص`);
  if(iss.featureOpp)causes.push('💡 هذه المشكلة تكشف حاجة حقيقية قابلة للتحويل لميزة منتج');
  return causes;
}

export function detectCrossClientIssues(){
  const byType={};
  (Array.isArray(clients)?clients:[]).filter(c=>c&&typeof c==='object').forEach(c=>{
    (c.issues||[]).filter(Boolean).forEach(iss=>{
      const k=iss.type;
      if(!byType[k])byType[k]={type:k,count:0,clientNames:[],items:[]};
      if(!byType[k].clientNames.includes(c.fullName))byType[k].clientNames.push(c.fullName);
      byType[k].count++;
      byType[k].items.push({title:iss.title,client:c.fullName,priority:iss.priority,source:iss.source});
    });
  });
  return Object.values(byType).filter(x=>x.clientNames.length>=2).sort((a,b)=>b.count-a.count);
}

export function computeRiskProfile(c){
  if (!c || typeof c !== 'object') {
    return { level: 'low', risks: [], score: 0, customerValue: 0, customerHealth: 0, customerRisk: 0 };
  }
  checkCacheValidity();
  if (riskCache.has(c)) {
    return riskCache.get(c);
  }
  const dims = computeCustomerDimensions(c, { maxDevicesRef: cachedMaxInsts });
  const sc = computeScore(c) || { total: 0 };
  const risks = [...(dims.riskReasons || [])];
  let level = dims.riskLevel || 'low';

  if (sc.total < 25 && !risks.some(r => r.includes('نقاط'))) {
    risks.push('نقاط التفاعل منخفضة — يُنصح بجدولة متابعة وتنشيط الحساب');
    level = 'high';
  } else if (sc.total < 50 && level === 'low') {
    risks.push('نقاط التفاعل دون المتوسط');
    level = 'medium';
  }

  const res = {
    level,
    risks,
    score: sc.total,
    customerValue: dims.customerValue,
    customerHealth: sc.total,
    customerRisk: dims.customerRisk,
    dimensions: dims
  };
  riskCache.set(c, res);
  return res;
}

export function computeGlobalStats(){
  const safeClients=(Array.isArray(clients)?clients:[]).filter(c=>c&&typeof c==='object');
  const totalProgsGlobal=safeClients.reduce((s,c)=>s+(c.programs||[]).length,0);
  const totalInstGlobal=safeClients.reduce((s,c)=>s+(c.programs||[]).reduce((a,p)=>a+(Number(p?.installationsCount)||1),0),0);
  const allIssues=safeClients.flatMap(c=>(c.issues||[]).filter(Boolean).map(i=>({...i,clientName:c.fullName,clientId:c.id})));
  const allReqs=safeClients.flatMap(c=>(c.requirements||[]).filter(Boolean).map(r=>({...r,clientName:c.fullName,clientId:c.id})));
  const openIssues=allIssues.filter(i=>i.status==='مفتوح'||i.status==='قيد المعالجة'||i.status==='جديد');
  const slaBreachedIssues=openIssues.filter(i=>evaluateIssueSla(i).breached);
  const featureOpps=allIssues.filter(i=>i.featureOpp);
  const highRiskClients=safeClients.filter(c=>computeRiskProfile(c).level==='high');
  const solvedIssuesCount = allIssues.filter(i => i.status === 'محلول' || i.status === 'مغلق').length;
  const resolutionRate = allIssues.length ? Math.round((solvedIssuesCount / allIssues.length) * 100) : 100;
  const confirmedClientsCount = safeClients.filter(c => isConfirmedClientStatus(c.status)).length;
  const topClients = safeClients
    .filter(c => isConfirmedClientStatus(c.status) || getProgramStats(c).total > 0)
    .map(c => {
      const ps = getProgramStats(c) || { total: 0, totalInstalls: 0 };
      return {
        client: c,
        score: computeScore(c).total,
        programsCount: ps.total || 0,
        devicesCount: ps.totalInstalls || 0
      };
    })
    .sort((a, b) => b.devicesCount - a.devicesCount || b.score - a.score)
    .slice(0, 5);
  const crossIssues=detectCrossClientIssues();
  const avgScore=safeClients.length?Math.round(safeClients.reduce((s,c)=>s+computeScore(c).total,0)/safeClients.length):0;
  const impactW={عالي:3,متوسط:2,منخفض:1};const prioW={عاجل:4,عاجلة:4,عالية:3,متوسطة:2,منخفضة:1};
  const topReqs=[...allReqs].filter(r=>r.status!=='مرفوض').sort((a,b)=>
    ((impactW[b.impact]||1)+(prioW[b.priority]||1))-((impactW[a.impact]||1)+(prioW[a.priority]||1))).slice(0,5);
  return{totalProgsGlobal,totalInstGlobal,openIssues,solvedIssuesCount,resolutionRate,confirmedClientsCount,topClients,slaBreachedIssues,featureOpps,highRiskClients,crossIssues,avgScore,topReqs,allReqs,allIssues};
}

export function computeAlerts(){
  const alerts=[];const now=Date.now();const DAY=86400000;
  (Array.isArray(clients)?clients:[]).filter(c=>c&&typeof c==='object').forEach(c=>{
    const confirmed = isConfirmedClientStatus(c.status);
    if(confirmed&&c.lastContact){
      const ds=Math.floor((now-new Date(c.lastContact+'T00:00').getTime())/DAY);
      if(ds>=60)alerts.push({type:'NO_CONTACT',cid:c.id,
        msg:`لم يتم التواصل مع ${c.fullName} منذ ${ds} يوم`,
        sub:c.company,level:'urgent',icon:'📞'});
      else if(ds>=30)alerts.push({type:'NO_CONTACT',cid:c.id,
        msg:`لم يتم التواصل مع ${c.fullName} منذ ${ds} يوم`,
        sub:c.company,level:'info',icon:'📞'});
    }
    (c.issues||[]).filter(i=>i&&(i.status==='مفتوح'||i.status==='قيد المعالجة'||i.status==='جديد')).forEach(iss=>{
      const sla = evaluateIssueSla(iss, now);
      if (sla.breached) {
        alerts.push({type:'SLA_BREACHED',cid:c.id,
          msg:`تجاوز SLA (${sla.elapsedHours}سا / ${sla.slaHours}سا): ${iss.title}`,
          sub:c.fullName+' — '+(iss.assignedStaffName||'غير مسند'),level:'urgent',icon:'⏱️'});
      }
      if (iss.priority === 'عاجل' || iss.priority === 'عاجلة') {
        alerts.push({type:'URGENT_ISSUE',cid:c.id,
          msg:`مشكلة عاجلة: ${iss.title}`,
          sub:c.fullName+' — '+(c.wilaya||''),level:'urgent',icon:'🚨'});
      }
    });
    const dims = computeCustomerDimensions(c, { nowMs: now, maxDevicesRef: cachedMaxInsts });
    if (dims.indicators.daysSinceUsage !== null && dims.indicators.daysSinceUsage >= 30 && confirmed) {
      alerts.push({type:'LOW_USAGE',cid:c.id,
        msg:`آخر استخدام للبرنامج منذ ${dims.indicators.daysSinceUsage} يوم (${c.fullName})`,
        sub:c.company,level:dims.indicators.daysSinceUsage >= 60 ? 'urgent' : 'info',icon:'📉'});
    }
    if (c.supportContractStatus === 'منتهي' || (dims.indicators.renewalDaysRemaining !== null && dims.indicators.renewalDaysRemaining <= 30)) {
      alerts.push({type:'RENEWAL_DUE',cid:c.id,
        msg:c.supportContractStatus === 'منتهي'
          ? `عقد الدعم التقني منتهي: ${c.fullName}`
          : `موعد تجديد العقد/الخدمة خلال ${Math.max(0, dims.indicators.renewalDaysRemaining)} يوم: ${c.fullName}`,
        sub:c.company,level:'urgent',icon:'🛡️'});
    }
    if (dims.indicators.avgSatisfaction !== null && dims.indicators.avgSatisfaction < 3) {
      alerts.push({type:'LOW_SATISFACTION',cid:c.id,
        msg:`انخفاض تقييم رضا ${c.fullName} (${dims.indicators.avgSatisfaction}/5)`,
        sub:c.company,level:'urgent',icon:'⭐'});
    }
  });
  return alerts.sort((a,b)=>a.level==='urgent'&&b.level!=='urgent'?-1:b.level==='urgent'&&a.level!=='urgent'?1:0);
}

export function calcAutoConf(source,type,repeatCount,title){
  let base=50;const t=(title||'').toLowerCase();
  if(source==='نظام'){base=(type==='خطأ تقني'||type==='أداء')?72:58;if(repeatCount>=3)base=Math.min(95,base+18);if(repeatCount>=5)base=Math.min(98,base+8);}
  else if(source==='سوء استخدام'){base=type==='خطأ مستخدم'?82:55;}
  else if(source==='شبكة'){base=(t.includes('اتصال')||t.includes('شبكة')||t.includes('بطيء')||t.includes('إنترنت'))?80:62;}
  else if(source==='عميل'){base=62;}
  return Math.min(100,base);
}

export function autoDetectFeatureOpp(issues){
  if (!issues || !Array.isArray(issues)) return;
  issues.forEach(i=>{
    if(i.repeatCount>=3&&i.source!=='سوء استخدام')i.featureOpp=true;
    if(i.source==='عميل'&&i.priority==='عالية'&&i.repeatCount>=2)i.featureOpp=true;
  });
}

export function generateAutoNote(c){
  if (!c || typeof c !== 'object') {
    return { text: '', action: '', tags: [] };
  }
  checkCacheValidity();
  if (noteCache.has(c)) {
    return noteCache.get(c);
  }
  const hist = (c.contactHistory||[]);
  const issues = c.issues||[];
  const reqs = c.requirements||[];
  const progs = c.programs||[];
  const today = new Date(); today.setHours(0,0,0,0);

  const last30 = hist.filter(h=>{
    const d=new Date(h.date+'T00:00'); return(today-d)/86400000<=30;
  }).length;
  const last90 = hist.filter(h=>{
    const d=new Date(h.date+'T00:00'); return(today-d)/86400000<=90;
  }).length;
  const daysSinceLast = c.lastContact
    ? Math.floor((today-new Date(c.lastContact+'T00:00'))/86400000) : 999;

  const openIss = issues.filter(i=>i.status==='مفتوح'||i.status==='قيد المعالجة'||i.status==='جديد');
  const urgIss  = openIss.filter(i=>i.priority==='عاجل'||i.priority==='عاجلة');
  const repeated= issues.filter(i=>i.repeatCount>=3);
  const techIss = issues.filter(i=>i.type==='خطأ تقني'||i.type==='أداء');

  const hiReqs  = reqs.filter(r=>r.impact==='عالي'&&r.status!=='مرفوض');
  const pendReqs= reqs.filter(r=>r.status==='مقترح'||r.status==='قيد الدراسة');

  const parts=[];
  const tags=[];

  const confirmed = isConfirmedClientStatus(c.status);
  const unconfirmed = isUnconfirmedClientStatus(c.status);
  const signals = inspectClientSignals(c);

  if (confirmed) tags.push({ t: 'مؤكد', cls: 'green' });
  else tags.push({ t: 'غير مؤكد', cls: 'yellow' });

  if(last30>=3){
    parts.push('يتواصل بشكل متكرر ومنتظم');
    tags.push({t:'تواصل مكثف',cls:'green'});
  } else if(last30>=1){
    parts.push('تواصل منتظم خلال الشهر الأخير');
  } else if(daysSinceLast<=60&&last90>=1){
    parts.push('تواصل متقطع — لم يتصل خلال 30 يوم الأخيرة');
    tags.push({t:'تواصل ضعيف',cls:'yellow'});
  } else if(daysSinceLast>60&&confirmed){
    parts.push(`غياب تواصل لـ ${daysSinceLast} يوم — يستدعي المتابعة العاجلة`);
    tags.push({t:'غياب تواصل',cls:'red'});
  }

  if(urgIss.length>0){
    parts.push(`يعاني من ${urgIss.length} مشكلة عاجلة لم تُحل بعد`);
    tags.push({t:'مشاكل عاجلة',cls:'red'});
  } else if(openIss.length>0){
    parts.push(`لديه ${openIss.length} مشكلة مفتوحة قيد المعالجة`);
    tags.push({t:'مشاكل مفتوحة',cls:'yellow'});
  } else if(issues.length>0){
    parts.push('جميع المشاكل المسجلة محلولة');
    tags.push({t:'مشاكل محلولة ✓',cls:'green'});
  }

  if(repeated.length>=2){
    parts.push(`${repeated.length} مشاكل تتكرر باستمرار تشير إلى خلل بنيوي`);
    tags.push({t:'مشاكل متكررة',cls:'red'});
  }
  if(techIss.length>=3&&confirmed){
    parts.push('يعاني من مشاكل تقنية متعددة — يحتاج دعماً تقنياً مكثفاً');
  }

  if(hiReqs.length>=2){
    parts.push(`طلب ${hiReqs.length} ميزات ذات تأثير عالٍ — عميل مشارك ومهتم بالتطوير`);
    tags.push({t:'تفاعل عالٍ',cls:'green'});
  } else if(pendReqs.length>0){
    parts.push(`لديه ${pendReqs.length} طلب قيد الانتظار — يتوقع ردوداً`);
  }

  if(unconfirmed){
    if(!signals.hasPrograms && !signals.hasContacts && !signals.hasNotesOrRecords){
      parts.push('عميل غير مؤكد — لم يُسجّل له برنامج ولا مكالمة ولا ملاحظات بعد');
      tags.push({t:'بدون برامج وتواصل',cls:'yellow'});
    } else if(!signals.hasPrograms){
      parts.push('عميل غير مؤكد — لا يملك برامج مسجلة حالياً ويحتاج متابعة');
      tags.push({t:'بدون برامج',cls:'yellow'});
    } else {
      parts.push('عميل غير مؤكد — بانتظار استكمال التواصل والتأكيد');
    }
  }

  let action='';
  if(urgIss.length>0) action='🔴 أولوية: حل المشاكل العاجلة فوراً';
  else if(unconfirmed) action='📞 أولوية: التواصل مع العميل وتأكيد وضعيته وبرامجه';
  else if(daysSinceLast>45&&confirmed) action='🔵 أولوية: جدولة مكالمة متابعة';
  else if(repeated.length>=2) action='🟠 أولوية: جلسة تقنية لحل المشاكل الجذرية';
  else if(openIss.length===0&&confirmed) action='✅ الوضع مستقر — استمر في المتابعة الدورية';

  if(parts.length===0) parts.push('لا توجد بيانات كافية لتوليد تحليل تلقائي.');

  const res = {text:parts.join('، ')+'.',action,tags};
  noteCache.set(c, res);
  return res;
}

export function getIssueSlaStatus(issue, nowMs = Date.now()) {
  const res = evaluateIssueSla(issue, nowMs);
  return {
    ...res,
    isBreached: Boolean(res.breached)
  };
}

export function getClientCsatStats(client) {
  const issues = Array.isArray(client?.issues) ? client.issues.filter(Boolean) : [];
  const ratings = issues
    .map(i => Number(i.customerRating ?? i.csatScore))
    .filter(n => Number.isFinite(n) && n >= 1 && n <= 5);
  if (ratings.length === 0) return { avg: null, count: 0 };
  const sum = ratings.reduce((s, n) => s + n, 0);
  return {
    avg: Number((sum / ratings.length).toFixed(1)),
    count: ratings.length
  };
}

export function computeCustomerAxes(client, tasks = []) {
  const nowMs = Date.now();
  const dims = computeCustomerDimensions(client, { nowMs });
  const ind = dims.indicators || {};
  const todayStr = new Date(nowMs).toISOString().split('T')[0];
  const safeTasks = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
  const overdueTasksCount = safeTasks.filter(t => {
    if (client?.id !== undefined && String(t.clientId || '') !== String(client.id)) return false;
    if (t.status === 'مكتملة' || t.status === 'ملغاة') return false;
    return Boolean(t.dueDate && String(t.dueDate).trim() < todayStr);
  }).length;

  const valueScore = Number(dims.customerValue || 0);
  const healthScore = Number(dims.customerHealth || 0);
  const riskScore = Number(dims.customerRisk || 0);

  const valueLevel = valueScore >= 70 ? 'high' : valueScore >= 40 ? 'medium' : 'low';
  const healthLevel = healthScore >= 75 ? 'excellent' : healthScore >= 55 ? 'good' : healthScore >= 35 ? 'fair' : 'poor';
  const riskLevel = dims.riskLevel || (riskScore >= 55 ? 'high' : riskScore >= 28 ? 'medium' : 'low');

  const indicators = [
    { key: 'lastProgramUsage', label: 'آخر استخدام للبرنامج', value: ind.daysSinceUsage },
    { key: 'repeatedIssuesCount', label: 'المشاكل المتكررة', value: ind.repeatedIssuesCount || 0 },
    { key: 'slaBreachedOpenCount', label: 'تجاوزات SLA', value: ind.slaBreachedOpenCount || 0 },
    { key: 'avgSatisfaction', label: 'تقييم رضا العميل', value: ind.avgSatisfaction },
    { key: 'daysSinceContact', label: 'أيام منذ آخر تواصل', value: ind.daysSinceContact },
    { key: 'supportContractStatus', label: 'عقد الدعم التقني', value: ind.supportContractStatus || 'غير محدد' },
    { key: 'openDealsCount', label: 'الصفقات المفتوحة', value: ind.openDealsCount || 0 },
    { key: 'overdueTasksCount', label: 'المهام المتأخرة', value: overdueTasksCount }
  ];

  return {
    valueScore,
    healthScore,
    riskScore,
    valueLevel,
    healthLevel,
    riskLevel,
    riskReasons: dims.riskReasons || [],
    indicators,
    dimensions: dims
  };
}
