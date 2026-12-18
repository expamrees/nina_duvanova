const routes={
  '/finance/care-rates/':'care-rates',
  '/finance/signatures/':'signatures',
  '/finance/to-pay/':'payment-queue',
  '/finance/':'plan','/finance/contractors/':'contractors','/finance/expenses/':'expenses',
  '/finance/documents/':'files','/finance/statuses/':'alerts','/finance/work/':'',
  '/finance/payments/':'calculations','/finance/contract-profile/':'contract-profile','/finance/review/':'finance-review','/traffic/':'ads','/traffic/weekly/':'ads-week',
  '/traffic/monthly/':'ads-month','/traffic/exports/':'gc','/traffic/contractors/':'traffic-people',
  '/account/':'password','/login/':'login','/':'dashboard',
  '/analytics/club/':'club','/analytics/club/base/':'club-base','/analytics/monitors/club-sales/':'club-monitor','/analytics/money/':'business-money','/analytics/traffic/':'business-traffic','/analytics/funnels/':'business-funnels','/analytics/customers/':'business-customers','/analytics/products/':'business-products','/analytics/sources/':'business-sources','/analytics/':'analytics','/settings/users/':'users',
  '/settings/integrations/':'integrations','/settings/audit/':'audit',
  '/finance/contractors/new/':'people'
};
export const launchPath=path=>/^\/launches\/(?:[A-Za-z0-9_-]+\/)?$/.test(path);
export const panelPath=path=>Object.hasOwn(routes,path)||launchPath(path)||/^\/finance\/(?:contractors|calculations)\/[^/]+\/$/.test(path)||/^\/traffic\/contractors\/[^/]+\/$/.test(path);
export function panelQuery(url) {
  const query=new URLSearchParams(url.search);
  const trafficMatch=url.pathname.match(/^\/traffic\/contractors\/([^/]+)\/$/);
  const match=url.pathname==='/finance/contractors/new/'?null:url.pathname.match(/^\/finance\/(contractors|calculations)\/([^/]+)\/$/);
  if(trafficMatch) {
    query.set('tab','people');query.set('from','target');
    if(trafficMatch[1]!=='new') query.set('person',decodeURIComponent(trafficMatch[1]));
    return query;
  }
  if(match) {
    if(match[1]==='contractors') {query.set('tab','people');query.set('person',decodeURIComponent(match[2]));}
    else {query.delete('tab');query.set('case',decodeURIComponent(match[2]));}
  } else {
    const tab=routes[url.pathname];
    if(tab==='login') query.delete('tab');
    else query.set('tab',tab);
    if(url.pathname==='/traffic/weekly/') query.delete('reportType');
    if(url.pathname==='/traffic/monthly/') query.set('reportType','month');
  }
  return query;
}
export function canonical(query,user) {
  const params=new URLSearchParams(query);
  const tab=params.get('tab')||'';
  let path;
  if(params.has('case')) {path='/finance/calculations/'+encodeURIComponent(params.get('case'))+'/';params.delete('case');}
  else if(tab==='people'&&params.get('person')) {path=(params.get('from')==='target'?'/traffic/':'/finance/')+'contractors/'+encodeURIComponent(params.get('person'))+'/';params.delete('person');}
  else if(tab==='people') path=(params.get('from')==='target'?'/traffic/':'/finance/')+'contractors/new/';
  else if(tab==='ads') path=params.get('reportType')==='month'||/^\d{4}-\d{2}$/.test(params.get('period')||'')?'/traffic/monthly/':'/traffic/';
  else path=({
    dashboard:'/',plan:'/finance/',contractors:'/finance/contractors/',expenses:'/finance/expenses/',
    files:'/finance/documents/',alerts:'/finance/statuses/',calculations:'/finance/payments/','contract-profile':'/finance/contract-profile/','finance-review':'/finance/review/',signatures:'/finance/signatures/','payment-queue':'/finance/to-pay/','care-rates':'/finance/care-rates/',
    'ads-week':'/traffic/weekly/','ads-month':'/traffic/monthly/',gc:'/traffic/exports/',
    'traffic-people':'/traffic/contractors/',password:'/account/',analytics:'/analytics/',
    'business-money':'/analytics/money/','business-traffic':'/analytics/traffic/','business-funnels':'/analytics/funnels/','business-customers':'/analytics/customers/','business-products':'/analytics/products/','business-sources':'/analytics/sources/',club:'/analytics/club/','club-base':'/analytics/club/base/','club-monitor':'/analytics/monitors/club-sales/',users:'/settings/users/',integrations:'/settings/integrations/',audit:'/settings/audit/'
  })[tab]||(user?.advertiser?'/traffic/weekly/':user?.role==='admin'?'/finance/':'/finance/work/');
  params.delete('tab');params.delete('reportType');
  if(path.startsWith('/traffic/contractors/')) params.delete('from');
  return path+(params.size?'?'+params:'');
}
export function panelLinks(html,user) {
  return html.replace(/\b(href|action)="(\/smz\/[^"]*)"/g,(all,attr,value)=>{
    const url=new URL(value.replaceAll('&amp;','&'),'http://panel');
    if(url.pathname!=='/smz/') return all;
    const next=(canonical(url.searchParams,user)+url.hash).replaceAll('&','&amp;');
    return attr+'="'+next+'"';
  });
}
export const canFinance=user=>Boolean(user&&!user.financeDisabled&&
  (user.role==='admin'||user.role==='curator'||user.accountant||(!user.advertiser&&!user.requestsOnly)||user.financeAccess));
export const canTraffic=user=>Boolean(user&&(user.canPreview||(user.trafficAccess??(user.role==='admin'||user.advertiser))));
export const canAnalytics=user=>Boolean(user&&(user.canPreview||(user.analyticsAccess??user.role==='admin')));
export const canTranscribe=user=>Boolean(user?.active&&!user.testRun&&['admin','staff','curator'].includes(user.role));
export function services(user) {
  return [
    ['Главная','/'],
    ...(user.active&&['admin','staff','curator'].includes(user.role)&&!user.testRun?[['Календарь запусков','/launches/']]:[]),
    ...(canFinance(user)?[['Финконтроль','/finance/']]:[]),
    ...(canTraffic(user)?[['Трафик','/traffic/']]:[]),
    ...(user.requestsRole?[['Заявки','/requests/']]:[]),
    ...(canTranscribe(user)?[['Транскрибатор','/transcriber/']]:[]),
    ...(canAnalytics(user)?[['Аналитика','/analytics/']]:[]),
    ...(user.canPreview?[['Управление','/settings/users/']]:[])
  ];
}
export function allowedTab(user,tab,query) {
  if(tab==='care-rates') return user?.role==='admin';
  if(!user) return true;
  if(!tab&&user.advertiser) return true;
  if(['dashboard','password','login'].includes(tab)) return true;
  if(['users','integrations','audit'].includes(tab)) return Boolean(user.canPreview);
  if(tab.startsWith('business-')||['analytics','club','club-base','club-monitor'].includes(tab)) return canAnalytics(user);
  if(['ads','ads-week','ads-month','gc','traffic-people'].includes(tab)) return canTraffic(user);
  if(tab==='people'&&query.get('from')==='target') return user.role==='admin'&&canTraffic(user);
  return canFinance(user);
}
export function safeReturnTo(value) {
  if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||value.includes('\\')||/[\r\n]/.test(value)) return '/';
  const url=new URL(value,'http://panel');
  if(url.origin!=='http://panel') return '/';
  if(['/','/login/','/account/'].includes(url.pathname)) return '/';
  if(url.pathname==='/transcriber/') url.searchParams.delete('fragment');
  return panelPath(url.pathname)||url.pathname==='/transcriber/'||url.pathname.startsWith('/requests/')?url.pathname+url.search:'/';
}
