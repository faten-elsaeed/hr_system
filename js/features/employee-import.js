// استيراد العاملين من Excel/CSV ومطابقة الأعمدة، واستيراد بقية الأقسام CSV/JSON.
import { MODULES } from "../domain/modules-registry.js?v=46";
import { state } from "../core/state.js?v=46";
import { canEdit } from "../core/permissions.js?v=46";
import { apiMode } from "../core/config.js?v=46";
import { saveRow, audit, saveDemo } from "../core/repository.js?v=46";
import { EMP_DUP_FIELDS, normalizeEmployeeKey, findDuplicateEmployee } from "../core/validation.js?v=46";
import { $, esc, uid } from "../ui/dom.js?v=46";
import { toast, withBusy, guardHandler } from "../ui/toast.js?v=46";
import { closeModal } from "../ui/modal.js?v=46";
import { parseCSV, downloadBackup } from "./export-backup.js?v=46";
import { render } from "../app/router.js?v=46";

export function normHeader(v){return String(v??"").trim().toLowerCase().replace(/[إأآ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[\s_\-\/()]+/g,"")}
const EMP_SYNONYMS={employee_no:["الرقم الوظيفي","رقم الموظف","كود الموظف","employee_no","employeeno","id"],name_ar:["الاسم بالعربية","الاسم","اسم الموظف","الاسم الكامل","name_ar","name"],name_en:["الاسم بالإنجليزية","name_en","englishname"],nationality:["الجنسية","nationality"],is_saudi:["سعودي؟","سعودي","is_saudi"],gender:["الجنس","gender"],birth_date:["تاريخ الميلاد","birth_date","dateofbirth"],national_id:["الهوية / الإقامة","رقم الهوية","رقم الإقامة","الهوية","الإقامة","national_id","iqama"],passport_no:["رقم الجواز","الجواز","passport_no","passport"],mobile:["الجوال","رقم الجوال","الهاتف","mobile","phone"],email:["البريد","البريد الإلكتروني","email"],branch:["الفرع","branch","المدرسة"],department:["الإدارة / القسم","القسم","الإدارة","department"],job:["المسمى الوظيفي","الوظيفة","المهنة","job","position"],manager:["المدير المباشر","المدير","manager"],hire_date:["تاريخ التعيين","تاريخ المباشرة","hire_date"],employment_status:["حالة العمل","الحالة","employment_status"],basic_salary:["الراتب الأساسي","الأساسي","basic_salary","salary"],housing:["بدل السكن","السكن","housing"],transport:["بدل النقل","النقل","transport"],other_allowances:["بدلات أخرى","البدلات","other_allowances"],iban_last4:["آخر 4 من الآيبان","الآيبان","iban_last4","iban"],notes:["ملاحظات","notes"]};
export function autoMap(header){const n=normHeader(header);for(const f of MODULES.employees.fields){if(normHeader(f.key)===n||normHeader(f.label)===n)return f.key;if((EMP_SYNONYMS[f.key]||[]).some(x=>normHeader(x)===n))return f.key}return ""}
export function excelDate(v){const n=Number(v);if(!Number.isFinite(n)||n<20000||n>80000)return v;return new Date(Date.UTC(1899,11,30)+n*86400000).toISOString().slice(0,10)}
export async function parseXLSX(file){
 const buf=new Uint8Array(await file.arrayBuffer()),dv=new DataView(buf.buffer);
 let eocd=-1;for(let i=buf.length-22;i>=0;i--){if(dv.getUint32(i,true)===0x06054b50){eocd=i;break}}
 if(eocd<0)throw new Error("ملف Excel غير صالح");
 const count=dv.getUint16(eocd+10,true);let off=dv.getUint32(eocd+16,true);const files={};
 for(let i=0;i<count;i++){const method=dv.getUint16(off+10,true),size=dv.getUint32(off+20,true),nlen=dv.getUint16(off+28,true),elen=dv.getUint16(off+30,true),clen=dv.getUint16(off+32,true),local=dv.getUint32(off+42,true),name=new TextDecoder().decode(buf.slice(off+46,off+46+nlen));files[name]={method,size,local};off+=46+nlen+elen+clen}
 async function read(name){const f=files[name];if(!f)return "";const nlen=dv.getUint16(f.local+26,true),elen=dv.getUint16(f.local+28,true),start=f.local+30+nlen+elen,data=buf.slice(start,start+f.size);if(f.method===0)return new TextDecoder().decode(data);if(f.method!==8||typeof DecompressionStream==="undefined")throw new Error("متصفحك لا يدعم قراءة Excel، احفظ الملف CSV");const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));return await new Response(stream).text()}
 const shared=[];const ss=await read("xl/sharedStrings.xml");
 if(ss){const doc=new DOMParser().parseFromString(ss,"application/xml");[...doc.getElementsByTagName("si")].forEach(si=>shared.push([...si.getElementsByTagName("t")].map(t=>t.textContent).join("")))}
 const sheetName=Object.keys(files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
 const xml=await read(sheetName);if(!xml)throw new Error("لا توجد ورقة بيانات في Excel");
 const doc=new DOMParser().parseFromString(xml,"application/xml"),grid=[];
 [...doc.getElementsByTagName("row")].forEach(row=>{const vals=[];[...row.getElementsByTagName("c")].forEach(c=>{const ref=c.getAttribute("r")||"",letters=ref.replace(/\d/g,"");let col=0;for(const ch of letters)col=col*26+(ch.charCodeAt(0)-64);col--;const t=c.getAttribute("t");let v="";if(t==="inlineStr")v=[...c.getElementsByTagName("t")].map(x=>x.textContent).join("");else{const raw=c.getElementsByTagName("v")[0]?.textContent||"";v=t==="s"?shared[Number(raw)]||"":raw}vals[col]=v});grid.push(vals)});
 const head=(grid.shift()||[]).map(x=>String(x??"").trim());
 return grid.filter(r=>r.some(x=>String(x??"").trim())).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]??""])));
}
export function openEmployeeImport(rows,fileName){
 if(!rows.length){toast("لا توجد صفوف للاستيراد");return}
 const headers=Object.keys(rows[0]),fields=MODULES.employees.fields;
 $("#modalTitle").textContent="مطابقة أعمدة استيراد الموظفين";
 $("#modalBody").innerHTML=`<p class="muted">الملف: ${esc(fileName)} • ${rows.length} صف. راجع مطابقة كل عمود، واختر «تجاهل» لما لا تريده. يفضل تنزيل نسخة احتياطية قبل الاستيراد.</p>
 <div class="mapping-wrap"><table><thead><tr><th>عمود الملف</th><th>أول قيمة</th><th>حقل المنصة</th></tr></thead><tbody>
 ${headers.map((h,i)=>`<tr><td><b>${esc(h)}</b></td><td>${esc(rows[0][h])}</td><td><select data-map="${i}"><option value="">تجاهل</option>${fields.map(f=>`<option value="${f.key}" ${autoMap(h)===f.key?"selected":""}>${esc(f.label)}</option>`).join("")}</select></td></tr>`).join("")}
 </tbody></table></div>
 <div class="form-grid" style="margin-top:1rem"><label>عند تكرار الرقم الوظيفي أو الهوية أو الجوال<select id="dupMode"><option value="skip">تخطي المكرر</option><option value="update">تحديث الموجود</option></select></label></div>
 <div class="form-actions"><button class="btn" id="importBackup">نسخة احتياطية أولًا</button><button class="btn primary" id="confirmImport">استيراد الموظفين</button><button class="btn" id="cancelImport">إلغاء</button></div>`;
 $("#modal").classList.remove("hidden");
 $("#cancelImport").onclick=closeModal;$("#importBackup").onclick=guardHandler(()=>downloadBackup());
 $("#confirmImport").onclick=guardHandler(()=>withBusy($("#confirmImport"),async()=>{
  const mapping=headers.map((h,i)=>[h,$('[data-map="'+i+'"]').value]).filter(x=>x[1]);
  if(!mapping.some(x=>x[1]==="name_ar")){toast("لازم مطابقة عمود الاسم بالعربية");return}
  let ok=0,skip=0,err=0;const dup=$("#dupMode").value;const seenInFile=new Set();
  for(const r of rows){
   const obj={branch:"المدينة المنورة",employment_status:"نشط",is_demo:"لا"};
   mapping.forEach(([h,k])=>{let v=r[h];const f=fields.find(x=>x.key===k);if(f?.type==="date")v=excelDate(v);if(f&&(f.type==="money"||f.type==="number"))v=Number(String(v??"").replace(/[^0-9.\-]/g,"")||0);obj[k]=typeof v==="string"?v.trim():v});
   if(!obj.name_ar){skip++;continue}
   if(!obj.is_saudi)obj.is_saudi=/سعود/.test(obj.nationality||"")?"نعم":"لا";
   if(obj.iban_last4)obj.iban_last4=String(obj.iban_last4).replace(/\s/g,"").slice(-4);
   const fileKeys=EMP_DUP_FIELDS.map(([f])=>normalizeEmployeeKey(f,obj[f])?f+":"+normalizeEmployeeKey(f,obj[f]):"").filter(Boolean);const dupInFile=fileKeys.some(k=>seenInFile.has(k));fileKeys.forEach(k=>seenInFile.add(k));const existing=findDuplicateEmployee(obj,state.data.employees||[])?.hit;if(dupInFile&&!existing&&dup==="skip"){skip++;continue}
   if(existing&&dup==="skip"){skip++;continue}
   obj.id=existing?existing.id:uid("emp");
   try{await saveRow("employees",{...(existing||{}),...obj},false);ok++}catch(e){err++}
  }
  audit("استيراد موظفين","ملفات العاملين","",ok+" من "+fileName+"، تخطي "+skip+"، أخطاء "+err);
  if(!apiMode())saveDemo();
  closeModal();toast("تم استيراد "+ok+" موظف، تخطي "+skip+(err?"، أخطاء "+err:""));render();
 }));
}
export async function importFile(file){
 const importKey=state.importModule;
 if(!canEdit(importKey)){toast("صلاحيتك في هذا القسم للعرض فقط، لا يمكن الاستيراد");return}
 return withBusy("import-file",()=>importFileInner(file));
}
async function importFileInner(file){
 const key=state.importModule;let rows;
 try{rows=file.name.toLowerCase().endsWith(".xlsx")?await parseXLSX(file):file.name.toLowerCase().endsWith(".json")?JSON.parse(await file.text()):parseCSV(await file.text())}catch(e){toast("تعذر قراءة الملف: "+e.message);return}
 if(!Array.isArray(rows)){toast("الملف يجب أن يحتوي قائمة سجلات");return}
 if(key==="employees"){openEmployeeImport(rows,file.name);return}
 let ok=0,err=0;for(const r of rows){const obj={...r,id:r.id||uid(key.slice(0,3))};MODULES[key].fields.forEach(f=>{if((f.type==="money"||f.type==="number")&&obj[f.key]!==undefined)obj[f.key]=Number(obj[f.key]||0)});try{await saveRow(key,obj,false);ok++}catch(e){err++}}
 audit("استيراد",MODULES[key].title,"",ok+" سجل من "+file.name+(err?"، أخطاء "+err:""));toast("تم استيراد "+ok+" سجل"+(err?"، وتعذر "+err:""));render();
}
