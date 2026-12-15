/* Alanana Finance / Studio V51 bridge. No server writes; existing Finance storage retained. */
(function(root){'use strict';
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const amt=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&Math.abs(x*100-Math.round(x*100))<1e-5;
const str=x=>typeof x==='string'&&x.trim().length>0&&x.length<=500;
const equal=(a,b)=>Number.isFinite(Number(a))&&Number.isFinite(Number(b))&&Math.abs(Number(a)-Number(b))<0.005;
const regKey=x=>String(x||'').trim().toUpperCase().replace(/\s+/g,'');
const fields=r=>({reg:regKey(r.reg),customer:String(r.customer||'').trim(),driver:String(r.driver||'').trim(),start:r.start,end:r.end,days:Number(r.days),total:r.totalOverride===true?Number(r.totalAmount):Number(r.days)*Number(r.rate),due:r.paymentDueDate||''});
const matches=(a,b)=>Object.keys(a).every(k=>k==='total'?equal(a[k],b[k]):a[k]===b[k]);
function stage(database,bookings,scope,makeId,today){
 const work=structuredClone(database), issues=[], conversions=[];let added=0,updated=0,payments=0,unchanged=0;
 if(!work.studioCloud51||typeof work.studioCloud51!=='object')work.studioCloud51={scope,seen:{}};
 const ledger=work.studioCloud51;if(ledger.scope!==scope)throw Error('Finance is already linked to a different Studio account. Do not mix accounts.');
 ledger.seen||={};work.vehicleTypes||={};
 const liveIds=new Set(Object.keys(bookings));
 for(const id of Object.keys(ledger.seen))if(!liveIds.has(id))issues.push(id+': missing from Studio; Finance retained.');
 for(const [id,record] of Object.entries(bookings)){
 const h=record?.financeLink51, label=String(record?.invoiceNo||id);
 const linked=work.safaris.filter(r=>r.studioSourceId===id);
 if(!h||h.state!=='ready') {if(h?.state==='review'||linked.length)issues.push(label+': '+(h?.state==='cancelled'?'Cancelled in Studio; review refunds and cancel in Finance manually.':h?.state==='review'?(h.issues||[]).join('; '):'Not ready; open and save confirmed booking in V51.'));else if(!h&&record?.bookingStatus==='Confirmed')issues.push(label+': open and save this confirmed booking in V51 first.');continue;}
 try{
 const b=h.booking,ps=h.payments;
 if(h.schema!=='alanana-finance-link-v51'||!b||b.sourceId!==id||record.id!==id||record.bookingStatus!=='Confirmed'||!str(id)||!str(b.invoiceNo)||!str(b.customer)||!date(b.start)||!date(b.end)||b.start>b.end||!Number.isInteger(b.days)||b.days<1||b.days>30||b.days!==(Date.parse(b.end)-Date.parse(b.start))/86400000+1||!amt(b.agreedTotal)||!amt(b.paid)||b.paid>b.agreedTotal+0.005||(b.due&&!date(b.due))||!['USD','TZS'].includes(b.currency)||!Array.isArray(b.vehicles)||b.vehicles.length!==1||!str(b.vehicles[0].reg)||!Array.isArray(ps))throw Error('Invalid or unsupported booking.');
 const fx=b.currency==='USD'?1:Number(b.fx);if(!Number.isFinite(fx)||fx<=0||(b.currency==='TZS'&&typeof b.fx!=='number'))throw Error('Missing or invalid saved TZS exchange rate.');
 const usdTotal=Math.round((b.agreedTotal/fx+Number.EPSILON)*100)/100;if(!amt(usdTotal)||(b.agreedTotal>0&&usdTotal<=0))throw Error('Invalid converted booking total.');
 const ids=new Set();for(const p of ps){if(!str(p.receiptNo)||p.sourceId!==id+':'+p.receiptNo||ids.has(p.sourceId)||!date(p.date)||!amt(p.amount)||p.amount<=0||p.currency!==b.currency)throw Error('Invalid or duplicate dated receipt.');ids.add(p.sourceId);}
 if(!equal(ps.reduce((a,p)=>a+p.amount,0),b.paid))throw Error('Receipt total differs from payments.');
 if(linked.length>1)throw Error('Duplicate linked bookings already in Finance.');
 let r=linked[0],fresh=!r,old=ledger.seen[id];
 if(r&&((r.studioCurrency52||'USD')!==b.currency||Number(r.studioFx52||1)!==fx))throw Error('Booking currency or exchange rate changed; reconcile manually.');
 if(fresh&&old)throw Error('A previously linked record was removed; no automatic recreation.');
 if(r?.studioCloudScope51&&r.studioCloudScope51!==scope)throw Error('Linked record belongs to another account.');
 const f={reg:regKey(b.vehicles[0].reg),customer:b.customer.trim(),driver:String(b.vehicles[0].name||'').trim(),start:b.start,end:b.end,days:b.days,total:usdTotal,due:b.due||''};
 if(fresh&&work.safaris.some(x=>String(x.customer||'').trim().toLowerCase()===f.customer.toLowerCase()&&x.start<=f.end&&x.end>=f.start))throw Error('Similar manual booking exists. Reconcile before linking.');
 if(work.safaris.some(x=>x.id!==r?.id&&x.status!=='cancelled'&&regKey(x.reg)===f.reg&&x.start<=f.end&&(x.status==='completed'&&x.completedAt?x.completedAt:x.end)>=f.start))throw Error('Vehicle booking overlaps another Finance record.');
 let changed=!fresh&&!matches(fields(r),f);
 if(changed&&(!r.studioCloudFields51||!matches(fields(r),r.studioCloudFields51)))throw Error('Finance booking was edited locally; review changes manually.');
 if(r?.status==='cancelled')throw Error('Finance booking cancelled; no automatic reactivation.');
 if(changed&&r.status==='completed')throw Error('Completed booking; review changes manually.');
 if(changed&&regKey(r.reg)!==f.reg&&work.expenses.some(e=>e.safariId===r.id))throw Error('Vehicle changed but expenses exist; reconcile manually.');
 if(r&&r.studioInvoiceNo&&r.studioInvoiceNo!==b.invoiceNo)throw Error('Linked invoice number changed; review manually.');
 const model=work.vehicleTypes[f.reg]||work.safaris.find(x=>regKey(x.reg)===f.reg&&x.vehicleType)?.vehicleType||'Not specified';
 const existing=r?work.payments.filter(p=>p.safariId===r.id):[];
 if(r&&Number(r.received||0)>0&&!r.legacyReceivedMigrated)throw Error('Legacy undated payment exists; reconcile manually.');
 if(existing.some(p=>!p.studioPaymentId))throw Error('Manual Finance payments exist; reconcile before syncing to avoid double counting.');
 for(const p of existing)if(!ids.has(p.studioPaymentId))throw Error('A linked payment is absent in Studio; review, no payment removed.');
 if(old?.paymentIds?.some(pid=>!existing.some(p=>p.studioPaymentId===pid)))throw Error('A previously linked payment was removed in Finance; no automatic recreation.');
 const rid=r?.id||makeId(),add=[];
 for(const p of ps){const prior=work.payments.filter(x=>x.studioPaymentId===p.sourceId);if(prior.length){if(prior.length!==1||prior[0].safariId!==rid||prior[0].date!==p.date||prior[0].currency!==p.currency||Number(prior[0].fx)!==fx||!equal(prior[0].amount,p.amount))throw Error('Linked receipt differs; review manually.');continue;}add.push({id:makeId(),safariId:rid,date:p.date,type:'Studio payment',amount:p.amount,currency:p.currency,fx,studioPaymentId:p.sourceId,studioReceiptNo:p.receiptNo,studioMethod:String(p.method||''),studioReference:String(p.reference||'')});}
 const metadata=!r?.studioCloudFields51||!old||r.studioCurrency52===undefined||!equal(r.studioOriginalTotal52,b.agreedTotal);
 if(!fresh&&!changed&&!add.length&&!metadata){unchanged++;continue;}
 const merged={...(r||{}),id:rid,reg:f.reg,vehicleType:changed&&regKey(r.reg)!==f.reg?model:r?.vehicleType||model,customer:f.customer,driver:f.driver,start:f.start,end:f.end,days:f.days,rate:0,totalOverride:true,totalAmount:f.total,paymentDueDate:f.due,status:r?.status&&(!changed||r.status==='completed')?r.status:f.start>today?'upcoming':'ongoing',studioSourceId:id,studioInvoiceNo:b.invoiceNo,studioCloudScope51:scope,studioCloudFields51:f,studioCurrency52:b.currency,studioFx52:fx,studioOriginalTotal52:b.agreedTotal};
 if(fresh){work.safaris.push(merged);added++;}else{work.safaris[work.safaris.indexOf(r)]=merged;if(changed||metadata)updated++;}
 if(model!=='Not specified'&&!work.vehicleTypes[f.reg])work.vehicleTypes[f.reg]=model;
 work.payments.push(...add);payments+=add.length;if(b.currency==='TZS')conversions.push(label+': TZS '+b.agreedTotal.toLocaleString('en-US')+' / '+fx+' = USD '+usdTotal.toFixed(2));ledger.seen[id]={paymentIds:[...ids]};
 }catch(e){issues.push(label+': '+e.message);}
 }
 return {work,added,updated,payments,unchanged,issues,conversions,changed:!!(added||updated||payments)};
}
if(typeof module!=='undefined'&&module.exports){module.exports={stage};return;}
if(typeof db==='undefined'||typeof persist!=='function'||typeof newId!=='function'||!Array.isArray(db.safaris)||!Array.isArray(db.payments)){console.warn('Finance V51: incompatible app');return;}
const host=document.getElementById('backup');if(!host)return;
const panel=document.createElement('section');panel.className='entry';panel.innerHTML=`<h3>Safari Studio connection</h3><p class="hint">Connection update 52 · USD & TZS</p><p class="hint">Use the same Supabase account as Safari Studio. This link reads confirmed USD and TZS bookings with one vehicle and dated receipts. TZS uses the saved booking exchange rate. Finance records and expenses remain on this device. Back up before connecting.</p><label>Supabase project URL<input type="url" id="sl51url" placeholder="https://your-project.supabase.co"></label><label>Publishable / anon key<input id="sl51key" autocomplete="off"></label><label>Account email<input type="email" id="sl51email" autocomplete="username"></label><label>Password<input type="password" id="sl51pass" autocomplete="current-password"></label><div class="actions"><button type="button" id="sl51sign">Connect</button><button type="button" id="sl51sync">Check / sync now</button><button type="button" id="sl51out">Disconnect</button></div><label><input type="checkbox" id="sl51auto" style="display:inline;width:auto"> Automatically import safe changes while Finance is open</label><p id="sl51status" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere">Not connected.</p>`;host.prepend(panel);
const el=id=>document.getElementById('sl51'+id), key='alanana-finance-studio-link-v51';let auth=null,busy=false,staleTab=false;window.addEventListener('storage',e=>{if(e.key==='alanana_finance_v1')staleTab=true;});const status=t=>el('status').textContent=t;
try{auth=JSON.parse(localStorage.getItem(key)||'null');if(auth&&!auth.reviewed52){auth.auto=false;auth.reviewed52=true;localStorage.setItem(key,JSON.stringify(auth));}}catch{};
function controls(){el('sign').disabled=busy;el('sync').disabled=busy||!auth;el('out').disabled=busy||!auth;el('auto').disabled=!auth||busy;el('auto').checked=!!auth?.auto;}
function config(){const u=new URL(el('url').value.trim()), k=el('key').value.trim();if(u.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/i.test(u.hostname)||u.pathname!=='/'||u.search||u.hash||u.username||u.password||u.port)throw Error('Use your Supabase project HTTPS URL.');let anon=k.startsWith('sb_publishable_');if(!anon){try{anon=JSON.parse(atob(k.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon';}catch{}}if(!anon)throw Error('Use only a publishable or anon key, never a secret key.');return {url:u.origin,key:k};}
async function request(cfg,path,opts={},token){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);try{const r=await fetch(cfg.url+path,{...opts,signal:controller.signal,cache:'no-store',headers:{apikey:cfg.key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});let x;try{x=await r.json();}catch{}if(!r.ok)throw Error(x?.message||x?.msg||x?.error_description||x?.error||'HTTP '+r.status);return x;}catch(e){if(e.name==='AbortError')throw Error('Connection timed out. Check internet and project URL, then retry.');if(e instanceof TypeError)throw Error('Cannot reach Supabase. Check internet, project URL and browser network restrictions.');throw e;}finally{clearTimeout(timer);}}
function store(){try{localStorage.setItem(key,JSON.stringify(auth));}catch{throw Error('Device storage unavailable.');}}
function setAuth(cfg,x,auto=false){if(!x?.user?.id||!x.access_token||!x.refresh_token)throw Error('Incomplete sign-in response.');auth={...cfg,user:x.user.id,email:x.user.email||'',token:x.access_token,refresh:x.refresh_token,expires:Date.now()+Number(x.expires_in||3600)*1000,auto,reviewed52:true};store();controls();}
async function token(){if(Date.now()<auth.expires-60000)return auth.token;const prior=auth;const x=await request(prior,'/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:prior.refresh})});if(x?.user?.id!==prior.user)throw Error('Account changed; sign in again.');setAuth(prior,x,prior.auto);return auth.token;}
function restoreForm(){if(auth){el('url').value=auth.url;el('key').value=auth.key;el('email').value=auth.email;status('Connected account saved. Check / sync now.');}controls();}
function report(r){return `New bookings: ${r.added} · Updated: ${r.updated} · New payments: ${r.payments} · Already linked: ${r.unchanged}`+(r.conversions.length?'\nTZS conversions:\n'+r.conversions.join('\n'):'')+(r.issues.length?'\nReview needed:\n'+r.issues.join('\n'):'');}
async function sync(manual){if(!auth||busy||(!manual&&!auth.auto))return;busy=true;controls();try{if(staleTab)throw Error('Finance changed in another tab. Reload this tab before syncing.');const beforeStorage=localStorage.getItem('alanana_finance_v1');if(!navigator.onLine)throw Error('Offline. Existing Finance records retained.');let t=await token();const scope=auth.url+':'+auth.user;const rows=await request(auth,'/rest/v1/alanana_workspace_v38?owner_id=eq.'+encodeURIComponent(auth.user)+'&select=revision,payload',{},t);if(!Array.isArray(rows)||rows.length!==1||!rows[0].payload?.bookings||Array.isArray(rows[0].payload.bookings))throw Error('No Studio cloud workspace found. Save and sync in Studio first.');
 const r=stage(db,rows[0].payload.bookings,scope,newId,new Date().toISOString().slice(0,10));if(!r.changed){status('No safe changes to import. '+report(r));return;}
 if(manual&&!confirm('Apply the following safe Studio changes to Finance?\n'+report(r))) {status('Not applied. '+report(r));return;}
 if(staleTab||localStorage.getItem('alanana_finance_v1')!==beforeStorage)throw Error('Finance changed during sync. Retry after checking your records.');const before=db;db=r.work;if(!persist()){db=before;try{localStorage.setItem('alanana_finance_v1',JSON.stringify(before));render();}catch{}throw Error('Finance save failed. Check backup before retrying.');}status('Synced '+new Date().toLocaleString()+'\n'+report(r));
 }catch(e){status('Sync not completed: '+e.message);}finally{busy=false;controls();}}
async function connect(){if(busy)return;busy=true;status('Connecting to Supabase…');controls();try{if(!navigator.onLine)throw Error('You are offline. Connect to the internet first.');const c=config(),pass=el('pass').value,email=el('email').value.trim();if(!email||!pass)throw Error('Enter your Safari Studio email and password.');const x=await request(c,'/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password:pass})});const scope=c.url+':'+x?.user?.id;if(db.studioCloud51?.scope&&db.studioCloud51.scope!==scope)throw Error('Different account from existing linked records.');setAuth(c,x,false);el('pass').value='';status('Connected. Select Check / sync now to review first import.');}catch(e){status('Connection failed: '+e.message);}finally{busy=false;controls();}}
// Delegation survives Finance menu rebuilds and avoids other menu click handlers.
document.addEventListener('click',e=>{const button=e.target.closest?.('#sl51sign,#sl51sync,#sl51out');if(!button)return;e.preventDefault();e.stopImmediatePropagation();if(button.id==='sl51sign')connect();else if(button.id==='sl51sync')sync(true);else if(!busy){auth=null;localStorage.removeItem(key);controls();status('Disconnected. Finance records retained.');}},true);
document.addEventListener('change',e=>{if(e.target.id!=='sl51auto')return;if(!auth||busy){controls();return;}if(e.target.checked&&!confirm('Enable automatic safe imports on this device? Use Studio as the payment source for linked bookings. Do not enter the same payments manually in Finance.')){e.target.checked=false;return;}auth.auto=e.target.checked;store();if(auth.auto)sync(false);},true);
restoreForm();setInterval(()=>{if(!document.hidden)sync(false);},30000);window.addEventListener('online',()=>sync(false));document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(false);});
})(typeof globalThis==='object'?globalThis:this);
