// التصدير CSV والنسخ الاحتياطي وقالب الاستيراد والحذف الجماعي.
import { MODULES, F, EMPLOYEE_RELATED_COLLECTIONS } from "../domain/modules-registry.js?v=46";
import { state, empName } from "../core/state.js?v=46";
import { canEdit, assertAdmin } from "../core/permissions.js?v=46";
import { api } from "../core/api-client.js?v=46";
import { apiMode } from "../core/config.js?v=46";
import { dataStore, ensureCollections } from "../core/data-store.js?v=46";
import { audit, saveDemo } from "../core/repository.js?v=46";
import { today } from "../ui/dom.js?v=46";
import { toast, withBusy } from "../ui/toast.js?v=46";
import { confirmModal, promptModal } from "../ui/modal.js?v=46";
import { render } from "../app/router.js?v=46";

export function csvEscape(v){v=String(v??"");if(/^\s*[=+\-@\t\r]/.test(v))v="'"+v;return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}
export function exportCSV(key,rows){
 if(key!=="wps_mudad"&&key!=="users"&&!canEdit(key)){toast("التصدير متاح لمن له صلاحية تعديل القسم فقط");return}
 if(key==="wps_mudad"&&!canEdit("payroll")){toast("التصدير متاح لمن له صلاحية تعديل الرواتب فقط");return}
 const fields=MODULES[key]?.fields||Object.keys(rows[0]||{}).map(k=>F(k,k));
 const head=fields.map(f=>f.key),labels=fields.map(f=>f.label);
 const lines=[labels.map(csvEscape).join(","),...rows.map(r=>head.map(k=>csvEscape(k==="employee_id"?empName(r[k]):r[k])).join(","))];
 const blob=new Blob(["\ufeff"+lines.join("\n")],{type:"text/csv;charset=utf-8"}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=key+"-"+today()+".csv";a.click();URL.revokeObjectURL(a.href);
 audit("تصدير",MODULES[key]?.title||key,"",rows.length+" سجل");toast("تم تصدير "+rows.length+" سجل");
}
export function parseCSV(text){
 const rows=[];let row=[],cell="",q=false;for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1];if(q&&c==='"'&&n==='"'){cell+='"';i++}else if(c==='"')q=!q;else if(!q&&(c===","||c===";"||c==="\t")){row.push(cell);cell=""}else if(!q&&(c==="\n"||c==="\r")){if(cell||row.length){row.push(cell);rows.push(row);row=[];cell=""}if(c==="\r"&&n==="\n")i++}else cell+=c}
 if(cell||row.length){row.push(cell);rows.push(row)}const head=rows.shift()||[];return rows.filter(r=>r.some(Boolean)).map(r=>Object.fromEntries(head.map((h,i)=>[h.trim(),r[i]||""])));
}

export function downloadBlob(name,content,type){const blob=new Blob([content],{type}),a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500)}
function xmlEsc(v){return String(v==null?"":v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
export function backupToExcelXml(backup){
 const used=new Set();let ws="";
 Object.entries(backup.sheets||{}).forEach(([name,sh])=>{
  let sn=String(name).replace(/[\\\/\?\*\[\]:]/g," ").slice(0,31)||"sheet";const base=sn;let i=2;
  while(used.has(sn.toLowerCase())){sn=(base.slice(0,28)+" "+i++).slice(0,31)}used.add(sn.toLowerCase());
  const headers=sh.headers&&sh.headers.length?sh.headers:[...new Set((sh.rows||[]).flatMap(r=>Object.keys(r)))];
  const cell=v=>{const n=typeof v==="number"&&isFinite(v);return `<Cell><Data ss:Type="${n?"Number":"String"}">${xmlEsc(v)}</Data></Cell>`};
  ws+=`<Worksheet ss:Name="${xmlEsc(sn)}"><Table><Row>${headers.map(cell).join("")}</Row>${(sh.rows||[]).map(r=>`<Row>${headers.map(h=>cell(r[h])).join("")}</Row>`).join("")}</Table></Worksheet>`;
 });
 return `<?xml version="1.0" encoding="UTF-8"?>\n<?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${ws}</Workbook>`;
}
export function localBackupPayload(){
 const sheets={};Object.entries(state.data||{}).forEach(([k,rows])=>{const arr=Array.isArray(rows)?rows:[];sheets[k]={headers:[...new Set(arr.flatMap(r=>Object.keys(r||{})))],rows:arr}});
 return {app:"نظام شؤون العاملين",backup_version:1,exported_at:new Date().toISOString(),exported_by:state.user?.username||"",sheet_count:Object.keys(sheets).length,total_rows:Object.values(sheets).reduce((a,s)=>a+s.rows.length,0),note:"نسخة محلية تجريبية من بيانات الواجهة الحالية",sheets};
}
export async function downloadAdminBackup(format="json"){
 try{assertAdmin("النسخة الاحتياطية لقاعدة البيانات لمدير النظام فقط")}catch(err){toast(err.message);return false}
 if(!await confirmModal("النسخة الاحتياطية","تنزيل نسخة احتياطية كاملة من قاعدة البيانات؟\nالملف يحتوي بيانات حساسة للعاملين والرواتب، احفظه في مكان آمن ولا ترسله لأحد.","تنزيل النسخة"))return false;
 try{
  toast("جارٍ تجهيز النسخة الاحتياطية…");
  const backup=apiMode()?await api("adminBackup",{format}):localBackupPayload();
  const stamp=today()+"-"+new Date().toTimeString().slice(0,5).replace(":","");
  if(format==="excel")downloadBlob("hr-database-backup-"+stamp+".xls",backupToExcelXml(backup),"application/vnd.ms-excel;charset=utf-8");
  else downloadBlob("hr-database-backup-"+stamp+".json",JSON.stringify(backup,null,2),"application/json;charset=utf-8");
  audit("نسخة احتياطية لقاعدة البيانات","النظام","",format);
  toast("تم تنزيل النسخة الاحتياطية: "+(backup.sheet_count||0)+" ورقة • "+(backup.total_rows||0)+" صف");return true;
 }catch(err){toast(err.message||"تعذر تجهيز النسخة الاحتياطية");return false}
}

export function downloadBackup(){return withBusy("admin-backup",()=>downloadAdminBackup("json"))}
export function downloadEmployeeTemplate(){const fields=MODULES.employees.fields;downloadBlob("قالب-استيراد-الموظفين.csv","\ufeff"+fields.map(f=>csvEscape(f.label)).join(",")+"\n"+fields.map(f=>f.key==="branch"?"المدينة المنورة":f.key==="employment_status"?"نشط":"").join(","),"text/csv;charset=utf-8");toast("تم تنزيل قالب الاستيراد")}
export function isDemoEmployee(e){return e.is_demo==="نعم"||e.is_demo===true||/^emp\d+$/.test(String(e.id||""))||String(e.notes||"").includes("بيانات تجريبية")}
export async function bulkDeleteEmployees(demoOnly){
 try{assertAdmin("الحذف الجماعي للمدير فقط")}catch(err){toast(err.message);return}
 await ensureCollections(["employees"],{background:true}); // قراءة قبل حذف جماعي: محمية
 const targets=(state.data.employees||[]).filter(e=>!demoOnly||isDemoEmployee(e));
 if(!targets.length){toast(demoOnly?"لا يوجد موظفون تجريبيون":"لا يوجد موظفون");return}
 const phrase=demoOnly?"احذف التجريبيين":"حذف الكل";
 const typed=await promptModal("تأكيد الحذف الجماعي",(demoOnly?"سيتم حذف ":"سيتم حذف كل ")+targets.length+" موظف وكل سجلاتهم المرتبطة.\nستنزل نسخة احتياطية JSON أولًا.\nللتأكيد اكتب: "+phrase);
 if(typed!==phrase){toast("ألغي الحذف");return}
 if(!(await downloadBackup())){toast("ألغي الحذف: لم تكتمل النسخة الاحتياطية");return}
 const ids=new Set(targets.map(e=>String(e.id)));
 const related=["dependents","contracts","iqamas","work_permits","passports","gov_tasks","gosi","medical","attendance","leaves","overtime","payroll","loans","eosb","discipline","evaluations","documents","alerts","custody","employee_requests","employee_movements"];
 try{
  await withBusy("bulk-delete-employees",async()=>{
  if(apiMode()){
   await ensureCollections(related,{background:true}); // قراءة قبل حذف جماعي: محمية
   for(const key of related)for(const r of [...(state.data[key]||[])].filter(r=>ids.has(String(r.employee_id))))await api("delete",{collection:key,id:r.id});
   for(const e of targets)await api("delete",{collection:"employees",id:e.id});
  }
  related.forEach(key=>{if(dataStore.isReady(key))dataStore.setRows(key,(state.data[key]||[]).filter(r=>!ids.has(String(r.employee_id))))});
  dataStore.setRows("employees",(state.data.employees||[]).filter(e=>!ids.has(String(e.id))));
  if(apiMode())dataStore.invalidate(EMPLOYEE_RELATED_COLLECTIONS.filter(k=>k!=="employees"));
  else["mailbox","whatsapp"].forEach(key=>{if(dataStore.isReady(key))dataStore.setRows(key,(state.data[key]||[]).filter(r=>!ids.has(String(r.employee_id))&&!ids.has(String(r.sender_employee_id))))});
  if(!apiMode()){audit(demoOnly?"حذف الموظفين التجريبيين":"حذف كل الموظفين","ملفات العاملين","",targets.length+" موظف");saveDemo()}
  toast("تم حذف "+targets.length+" موظف");render();
  });
 }catch(err){toast("تعذر إكمال الحذف: "+err.message)}
}

// النسخ الاحتياطي المجدول على Drive (خادمي): حالة + نسخ فوري + تفعيل المشغّل.
export function backupStatusText(status){
 if(!status||status.unavailable)return "حالة النسخ الاحتياطي غير متاحة بعد — حدّث سكريبت الخادم أولًا.";
 if(status.load_error)return "تعذر تحميل حالة النسخ الاحتياطي الآن — أعد فتح القسم للمحاولة مرة أخرى.";
 const last=status.last_success;
 const parts=[];
 parts.push(last?`آخر نسخة ناجحة: ${last.created_at} • ${last.total_rows} صف • ${last.sheet_count} ورقة${last.size_bytes?` • ${(last.size_bytes/1024).toFixed(0)}KB`:""} (${last.backup_type==="daily"?"تلقائية":"يدوية"})`:"لا توجد نسخة ناجحة مسجلة بعد.");
 parts.push(status.trigger_installed?"النسخ اليومي التلقائي مفعّل (2 فجرًا بتوقيت الرياض).":"النسخ اليومي التلقائي غير مفعّل بعد.");
 if(status.retention)parts.push("الاحتفاظ: "+status.retention+".");
 if(status.last_attempt&&status.last_attempt.status==="فاشلة")parts.push("آخر محاولة فشلت: "+(status.last_attempt.error||""));
 return parts.join(" ");
}
export async function fetchBackupStatus(){
 if(!apiMode())return null;
 try{return await api("adminBackupStatus",{})}catch(err){console.warn("backup status",err);return /إجراء غير معروف/.test(err&&err.message||"")?{unavailable:true}:{load_error:true}}
}
export async function runDriveBackup(){
 try{assertAdmin("النسخة الاحتياطية لمدير النظام فقط")}catch(err){toast(err.message);return null}
 if(!apiMode()){toast("النسخ على Drive يحتاج الاتصال بالخادم");return null}
 try{
  const out=await api("adminBackupNow",{});
  toast("تمت النسخة الاحتياطية على Drive: "+out.backup.total_rows+" صف");
  return out.status||await fetchBackupStatus();
 }catch(err){toast(err.message||"تعذر إنشاء النسخة الاحتياطية");return null}
}
export async function installDailyBackup(){
 try{assertAdmin("تفعيل النسخ اليومي لمدير النظام فقط")}catch(err){toast(err.message);return null}
 if(!apiMode()){toast("تفعيل النسخ اليومي يحتاج الاتصال بالخادم");return null}
 try{
  const out=await api("adminBackupInstallTrigger",{});
  toast(out.already?"النسخ اليومي التلقائي مفعّل من قبل":"تم تفعيل النسخ اليومي التلقائي (2 فجرًا)");
  return out.status||await fetchBackupStatus();
 }catch(err){toast(err.message||"تعذر تفعيل النسخ اليومي");return null}
}
