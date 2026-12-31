/* أدوات عامة: اختيار العناصر، الهروب من HTML، التواريخ والتنسيق — جزء من تقسيم app.js دون تغيير سلوك؛ ترتيب التحميل في index.html مهم */
"use strict";
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=p=>p+"_"+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const addDays=(d,n)=>{const x=new Date(d||today());x.setDate(x.getDate()+n);return x.toISOString().slice(0,10)};
const daysUntil=d=>d?Math.ceil((new Date(d)-new Date(today()))/86400000):9999;
const fmtMoney=v=>Number(v||0).toLocaleString("ar-SA-u-nu-latn",{minimumFractionDigits:2,maximumFractionDigits:2})+" ر.س";
const fmtDate=d=>d?new Date(d+"T00:00:00").toLocaleDateString("ar-SA-u-ca-gregory-nu-latn",{year:"numeric",month:"short",day:"numeric"}):"—";
