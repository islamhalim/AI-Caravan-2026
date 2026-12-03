import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, updateDoc, type Timestamp } from 'firebase/firestore';
import { Download, FileSpreadsheet, LogIn, LogOut, Pencil, RefreshCw, Save, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { auth, db, googleProvider } from './components/config/firebase';

const adminEmail = 'islamhalim@ieee.org';
type RegistrationView = 'tracks' | 'summit' | 'students';
type Registration = {
  id:string; name:string; title:string; email:string; phone:string; country:string; affiliation:string; ieeeId:string;
  dateOfBirth?:string; gender?:string; track?:string; trackSlug?:string; residency?:string; ieeeMembership?:string;
  attendancePackage?:string; feeUsd?:number; dietaryOrAccessibility?:string; paymentStatus?:string;
  competition?:string; competitionType?:string; teamName?:string; teamSize?:number; institution?:string;
  projectTitle?:string; projectSummary?:string; projectStage?:string; status?:string;
  members?:Array<{name:string;email:string;phone:string;academicStatus:string;institution:string;role:string;identityDocument?:{storagePath:string;originalName:string;contentType:string;size:number}}>;
  submittedAt?:Timestamp; confirmationEmail?:{status?:string;sentAt?:Timestamp;error?:string};
};
type ChartDatum = {label:string;value:number};

const packageLabels:Record<string,string> = {
  accommodation:'Accommodation Registration Package',
  'without-accommodation':'Full Registration Package',
  access:'Access Registration Package',
};
const trackOptions = [
  {name:'AI Expert',slug:'ai-expert'},
  {name:'AI Strategist',slug:'ai-strategist'},
  {name:'AI Engineer',slug:'ai-engineer'},
  {name:'AI Viber',slug:'ai-viber'},
  {name:'AI Administrator',slug:'ai-administrator'},
  {name:'AI Junior',slug:'ai-junior'},
];
const competitionLabels:Record<string,string>={
  'football-ai':'KORATECH — AI in Football Hackathon',
  'cybersecurity-ai':'AI in Cybersecurity Hackathon',
  'innovation-exhibition':'AI Innovation Exhibition',
};

function timestampText(value?:Timestamp){if(!value?.toDate)return '';return value.toDate().toLocaleString('en-GB',{timeZone:'Africa/Cairo'});}
function displayValue(field:string,value?:string|number){
  if(value===undefined||value===null||value==='')return 'Not specified';
  if(field==='attendancePackage')return packageLabels[String(value)]||String(value);
  if(field==='competitionType')return competitionLabels[String(value)]||String(value);
  if(field==='teamSize')return `${value} members`;
  if(field==='residency')return value==='egyptian'?'Egyptian':value==='non-egyptian'?'Non-Egyptian':String(value);
  if(field==='ieeeMembership')return value==='member'?'IEEE member':value==='non-member'?'Not an IEEE member':String(value);
  return String(value);
}
function countBy(items:Registration[],field:keyof Registration):ChartDatum[]{
  const counts=new Map<string,number>();
  items.forEach(item=>{const label=displayValue(String(field),item[field] as string|number|undefined);counts.set(label,(counts.get(label)||0)+1);});
  return [...counts.entries()].map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value||a.label.localeCompare(b.label));
}
function ageRangeData(items:Registration[]):ChartDatum[]{
  const ranges=[{label:'Under 18',min:0,max:17},{label:'18–24',min:18,max:24},{label:'25–34',min:25,max:34},{label:'35–44',min:35,max:44},{label:'45–54',min:45,max:54},{label:'55+',min:55,max:200}];
  const counts=new Map(ranges.map(range=>[range.label,0]));let unknown=0;const today=new Date();
  items.forEach(item=>{const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(item.dateOfBirth||'');if(!match){unknown+=1;return;}const year=Number(match[1]);const month=Number(match[2]);const day=Number(match[3]);let age=today.getFullYear()-year;if(today.getMonth()+1<month||(today.getMonth()+1===month&&today.getDate()<day))age-=1;const range=ranges.find(value=>age>=value.min&&age<=value.max);if(range)counts.set(range.label,(counts.get(range.label)||0)+1);else unknown+=1;});
  const result=ranges.map(range=>({label:range.label,value:counts.get(range.label)||0}));if(unknown)result.push({label:'Not specified',value:unknown});return result;
}
function BarChart({title,subtitle,data,tone}:{title:string;subtitle:string;data:ChartDatum[];tone:string}){
  const maximum=Math.max(...data.map(item=>item.value),1);
  return <article className={`admin-chart ${tone}`}><div className="admin-chart-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><strong>{data.reduce((sum,item)=>sum+item.value,0)}</strong></div><div className="admin-bars" role="img" aria-label={`${title}: ${data.map(item=>`${item.label}, ${item.value}`).join('; ')}`}>{data.map(item=><div className="admin-bar" key={item.label}><div><span>{item.label}</span><b>{item.value}</b></div><div className="admin-bar-track"><i style={{width:`${(item.value/maximum)*100}%`}}/></div></div>)}</div></article>;
}

export default function AdminRegistrations(){
  const [user,setUser]=useState<User|null>(null);const [authReady,setAuthReady]=useState(false);
  const [activeView,setActiveView]=useState<RegistrationView>('tracks');const [registrations,setRegistrations]=useState<Registration[]>([]);
  const [loading,setLoading]=useState(false);const [error,setError]=useState('');const [search,setSearch]=useState('');
  const [deletingId,setDeletingId]=useState('');const [notice,setNotice]=useState('');
  const [editing,setEditing]=useState<Registration|null>(null);const [savingEdit,setSavingEdit]=useState(false);
  const [category,setCategory]=useState('All categories');const [country,setCountry]=useState('All countries');const [emailStatus,setEmailStatus]=useState('All email statuses');
  const isAdmin=user?.email?.toLowerCase()===adminEmail;const isTrackView=activeView==='tracks';const isSummitView=activeView==='summit';const isStudentView=activeView==='students';
  const collectionName=isTrackView?'registrations-2026':isSummitView?'summit-registrations-2026':'student-competitions-2026';

  async function loadRegistrations(){
    setLoading(true);setError('');setNotice('');
    try{const snapshot=await getDocs(collection(db,collectionName));const rows=snapshot.docs.map(document=>({id:document.id,...document.data()} as Registration));rows.sort((a,b)=>(b.submittedAt?.toMillis?.()||0)-(a.submittedAt?.toMillis?.()||0));setRegistrations(rows);}
    catch(loadError){console.error('Could not load registrations',loadError);setError('Registrations could not be loaded. Confirm that the Firestore rules allow the authorized admin to read this collection.');}
    finally{setLoading(false);}
  }
  useEffect(()=>onAuthStateChanged(auth,currentUser=>{setUser(currentUser);setAuthReady(true);if(!currentUser)setRegistrations([]);}),[]);
  useEffect(()=>{if(isAdmin)void loadRegistrations();},[isAdmin,activeView]);

  const categories=useMemo(()=>[...new Set(registrations.map(item=>isTrackView?item.track:isSummitView?item.attendancePackage:item.competitionType).filter(Boolean) as string[])].sort(),[registrations,isTrackView,isSummitView]);
  const countries=useMemo(()=>[...new Set(registrations.map(item=>item.country).filter(Boolean))].sort(),[registrations]);
  const filtered=useMemo(()=>registrations.filter(item=>{const memberText=item.members?.map(member=>`${member.name} ${member.email} ${member.institution}`).join(' ')||'';const haystack=[item.name,item.email,item.phone,item.affiliation,item.ieeeId,item.teamName,item.projectTitle,item.institution,memberText].join(' ').toLowerCase();const itemCategory=isTrackView?item.track:isSummitView?item.attendancePackage:item.competitionType;const status=item.confirmationEmail?.status||'not sent';return(!search||haystack.includes(search.toLowerCase()))&&(category==='All categories'||itemCategory===category)&&(country==='All countries'||item.country===country)&&(isStudentView||emailStatus==='All email statuses'||status===emailStatus);}),[registrations,search,category,country,emailStatus,isTrackView,isSummitView,isStudentView]);
  const primaryStatistics=useMemo(()=>countBy(registrations,isTrackView?'track':isSummitView?'attendancePackage':'competitionType'),[registrations,isTrackView,isSummitView]);
  const countryStatistics=useMemo(()=>countBy(registrations,'country'),[registrations]);
  const thirdStatistics=useMemo(()=>isTrackView?ageRangeData(registrations):isSummitView?countBy(registrations,'residency'):countBy(registrations,'teamSize'),[registrations,isTrackView,isSummitView]);

  function switchView(view:RegistrationView){setActiveView(view);setRegistrations([]);setSearch('');setCategory('All categories');setCountry('All countries');setEmailStatus('All email statuses');setError('');setEditing(null);}
  async function login(){setError('');try{await signInWithPopup(auth,googleProvider);}catch(loginError){console.error('Admin sign-in failed',loginError);setError('Google sign-in could not be completed. Please try again.');}}
  async function deleteRegistration(item:Registration){
    const registrationType=isTrackView?'track':isSummitView?'summit':'student competition';
    const confirmed=window.confirm(`Delete the ${registrationType} registration for ${item.name} (${item.email})?\n\nThis action cannot be undone.`);
    if(!confirmed)return;
    setDeletingId(item.id);setError('');setNotice('');
    try{
      await deleteDoc(doc(db,collectionName,item.id));
      setRegistrations(current=>current.filter(registration=>registration.id!==item.id));
      setNotice(`Registration for ${item.name} was deleted successfully.`);
    }catch(deleteError){
      console.error('Could not delete registration',deleteError);
      setError('The registration could not be deleted. Confirm that you are signed in with the authorized admin account and try again.');
    }finally{setDeletingId('');}
  }
  function updateEditing(field:keyof Registration,value:string|number){setEditing(current=>current?{...current,[field]:value}:current);}
  async function saveRegistrationEdits(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!editing)return;
    setSavingEdit(true);setError('');setNotice('');
    try{
      if(isStudentView)throw new Error('Student competition entries use the dedicated review workflow.');
      const common={name:editing.name.trim(),title:editing.title.trim(),phone:editing.phone.trim(),country:editing.country.trim(),affiliation:editing.affiliation.trim(),ieeeId:(editing.ieeeId||'').trim()};
      const updates=isTrackView?{...common,dateOfBirth:editing.dateOfBirth||'',gender:editing.gender||'',track:editing.track||'',trackSlug:trackOptions.find(option=>option.name===editing.track)?.slug||editing.trackSlug||''}:{...common,residency:editing.residency||'',ieeeMembership:editing.ieeeMembership||'',attendancePackage:editing.attendancePackage||'',feeUsd:Number(editing.feeUsd||0),paymentStatus:editing.paymentStatus||'pending',dietaryOrAccessibility:editing.dietaryOrAccessibility||''};
      await updateDoc(doc(db,collectionName,editing.id),updates);
      setRegistrations(current=>current.map(registration=>registration.id===editing.id?{...registration,...updates}:registration));
      setNotice(`Registration for ${editing.name} was updated successfully.`);setEditing(null);
    }catch(editError){console.error('Could not update registration',editError);setError('The registration could not be updated. Confirm that you are signed in with the authorized admin account and try again.');}
    finally{setSavingEdit(false);}
  }
  async function exportExcel(){
    const {default:ExcelJS}=await import('exceljs');const workbook=new ExcelJS.Workbook();workbook.creator='IEEE CS Region 8 AI Caravan';const sheet=workbook.addWorksheet(isTrackView?'Track Registrations':isSummitView?'Summit Registrations':'Student Competitions',{views:[{state:'frozen',ySplit:1}]});
    sheet.columns=isTrackView?[
      {header:'Full Name',key:'name',width:28},{header:'Title',key:'title',width:25},{header:'Date of Birth',key:'dateOfBirth',width:16},{header:'Gender',key:'gender',width:18},{header:'Email',key:'email',width:34},{header:'Phone',key:'phone',width:20},{header:'Country',key:'country',width:20},{header:'Affiliation',key:'affiliation',width:32},{header:'IEEE ID',key:'ieeeId',width:16},{header:'Track',key:'track',width:24},{header:'Submitted (Cairo)',key:'submittedAtText',width:23},{header:'Confirmation Email',key:'emailStatus',width:20},{header:'Confirmation Sent (Cairo)',key:'emailSentAt',width:25},
    ]:isSummitView?[
      {header:'Full Name',key:'name',width:28},{header:'Title',key:'title',width:25},{header:'Email',key:'email',width:34},{header:'Phone',key:'phone',width:20},{header:'Country',key:'country',width:20},{header:'Affiliation',key:'affiliation',width:32},{header:'Residency',key:'residencyText',width:18},{header:'IEEE Membership',key:'membershipText',width:20},{header:'IEEE ID',key:'ieeeId',width:16},{header:'Package',key:'packageText',width:38},{header:'Fee (USD)',key:'feeUsd',width:14},{header:'Payment Status',key:'paymentStatus',width:18},{header:'Dietary / Accessibility',key:'dietaryOrAccessibility',width:32},{header:'Submitted (Cairo)',key:'submittedAtText',width:23},{header:'Confirmation Email',key:'emailStatus',width:20},
    ]:[
      {header:'Team Name',key:'teamName',width:28},{header:'Competition',key:'competitionText',width:32},{header:'Team Size',key:'teamSize',width:12},{header:'Team Leader',key:'name',width:26},{header:'Leader Email',key:'email',width:32},{header:'Phone',key:'phone',width:18},{header:'Country',key:'country',width:20},{header:'Institution',key:'institution',width:30},{header:'Project Title',key:'projectTitle',width:32},{header:'Project Stage',key:'projectStage',width:22},{header:'All Members',key:'membersText',width:55},{header:'Project Summary',key:'projectSummary',width:55},{header:'Status',key:'status',width:16},{header:'Submitted (Cairo)',key:'submittedAtText',width:23},
    ];
    filtered.forEach(item=>sheet.addRow({...item,submittedAtText:timestampText(item.submittedAt),emailStatus:item.confirmationEmail?.status||'not sent',emailSentAt:timestampText(item.confirmationEmail?.sentAt),residencyText:displayValue('residency',item.residency),membershipText:displayValue('ieeeMembership',item.ieeeMembership),packageText:displayValue('attendancePackage',item.attendancePackage),competitionText:competitionLabels[item.competitionType||'']||item.competition,membersText:item.members?.map(member=>`${member.role}: ${member.name} | ${member.email} | ${member.phone} | ${member.academicStatus} | ${member.institution} | ID file: ${member.identityDocument?.originalName||'Not uploaded'}`).join('\n')||''}));
    sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF002855'}};sheet.autoFilter={from:'A1',to:isTrackView?'M1':isSummitView?'O1':'N1'};sheet.eachRow(row=>{row.alignment={vertical:'middle',wrapText:true};});
    const buffer=await workbook.xlsx.writeBuffer();const blob=new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`AI-Caravan-2026-${isTrackView?'Track':isSummitView?'Summit':'Student-Competition'}-Registrations-${new Date().toISOString().slice(0,10)}.xlsx`;link.click();URL.revokeObjectURL(url);
  }

  if(!authReady)return <section className="admin-access"><RefreshCw className="spin"/><h1>Checking secure access…</h1></section>;
  if(!user)return <section className="admin-access"><ShieldCheck/><span className="eyebrow">Protected administration</span><h1>Registration Admin</h1><p>Sign in with the authorized Google account to view and export participant registrations.</p>{error&&<div className="form-message error">{error}</div>}<button className="btn primary" onClick={login}><LogIn/> Sign in with Google</button><small>Access is restricted to {adminEmail}</small></section>;
  if(!isAdmin)return <section className="admin-access"><ShieldCheck/><span className="eyebrow">Access denied</span><h1>This account is not authorized.</h1><p>You are signed in as <strong>{user.email}</strong>. Only {adminEmail} can access registration data.</p><button className="btn secondary" onClick={()=>signOut(auth)}><LogOut/> Sign out</button></section>;

  const sentCount=registrations.filter(item=>item.confirmationEmail?.status==='sent').length;const paidCount=registrations.filter(item=>item.paymentStatus==='paid').length;
  return <><section className="admin-hero"><div className="container"><div><span className="eyebrow">Protected administration</span><h1>2026 Registrations</h1><p>Signed in securely as {user.email}</p></div><button className="btn secondary" onClick={()=>signOut(auth)}><LogOut/> Sign out</button></div></section><section className="admin-dashboard container">
    <div className="admin-tabs" role="tablist" aria-label="Registration type"><button role="tab" aria-selected={isTrackView} className={isTrackView?'active':''} onClick={()=>switchView('tracks')}>Track Registrations</button><button role="tab" aria-selected={isSummitView} className={isSummitView?'active':''} onClick={()=>switchView('summit')}>Summit Registrations</button><button role="tab" aria-selected={isStudentView} className={isStudentView?'active':''} onClick={()=>switchView('students')}>Student Competitions</button></div>
    <div className="admin-view-heading"><div><span className="eyebrow">{isTrackView?'Arabic online cohort':isSummitView?'Cairo · 16–18 December':'Hackathons + innovation exhibition'}</span><h2>{isTrackView?'Track registrations':isSummitView?'Summit registrations':'Student team registrations'}</h2></div><p>{isTrackView?'Applications across the six online learning pathways.':isSummitView?'Summit packages, fees, membership, and participant logistics.':'Team applications across the Football AI and Cybersecurity AI hackathons and the AI Innovation Exhibition.'}</p></div>
    <div className="admin-metrics"><article><strong>{registrations.length}</strong><span>{isStudentView?'Registered teams':'Total registrations'}</span></article><article><strong>{categories.length}</strong><span>{isTrackView?'Selected tracks':isSummitView?'Package types':'Competition options'}</span></article><article><strong>{countries.length}</strong><span>Countries represented</span></article><article><strong>{isTrackView?sentCount:isSummitView?paidCount:registrations.reduce((total,item)=>total+(item.teamSize||0),0)}</strong><span>{isTrackView?'Confirmations sent':isSummitView?'Marked paid':'Student participants'}</span></article></div>
    <div className="admin-charts"><BarChart title={isTrackView?'Registrations by track':isSummitView?'Registrations by package':'Teams by competition'} subtitle={isTrackView?'Demand across the six learning pathways':isSummitView?'Participation package selections':'Applications across the three student opportunities'} data={primaryStatistics} tone="orange"/><BarChart title="Registrations by country" subtitle="Geographic reach of current applications" data={countryStatistics} tone="blue"/><BarChart title={isTrackView?'Participant age ranges':isSummitView?'Residency categories':'Teams by size'} subtitle={isTrackView?'Calculated from each submitted date of birth':isSummitView?'Egyptian and non-Egyptian participants':'Number of members in each registered team'} data={thirdStatistics} tone="cyan"/></div>
    <div className="admin-toolbar"><label className="admin-search"><Search/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder={isStudentView?'Search teams, leaders, members or projects':'Search name, email, phone or affiliation'} aria-label="Search registrations"/></label><select value={category} onChange={event=>setCategory(event.target.value)} aria-label={isTrackView?'Filter by track':isSummitView?'Filter by package':'Filter by competition'}><option value="All categories">{isTrackView?'All tracks':isSummitView?'All packages':'All competitions'}</option>{categories.map(value=><option key={value} value={value}>{isTrackView?value:isSummitView?displayValue('attendancePackage',value):competitionLabels[value]||value}</option>)}</select><select value={country} onChange={event=>setCountry(event.target.value)} aria-label="Filter by country"><option>All countries</option>{countries.map(value=><option key={value}>{value}</option>)}</select>{!isStudentView&&<select value={emailStatus} onChange={event=>setEmailStatus(event.target.value)} aria-label="Filter by confirmation email status"><option>All email statuses</option><option value="sent">sent</option><option value="error">error</option><option value="not sent">not sent</option></select>}<button className="btn secondary" onClick={loadRegistrations} disabled={loading}><RefreshCw className={loading?'spin':''}/> Refresh</button><button className="btn primary" onClick={exportExcel} disabled={!filtered.length}><Download/> Download Excel</button></div>
    {error&&<div className="form-message error">{error}</div>}{notice&&<div className="form-message success">{notice}</div>}<div className="admin-results"><span>{filtered.length} of {registrations.length} {isTrackView?'track':isSummitView?'summit':'student team'} registrations</span>{filtered.length!==registrations.length&&<button onClick={()=>{setSearch('');setCategory('All categories');setCountry('All countries');setEmailStatus('All email statuses');}}>Clear filters</button>}</div>
    <div className="admin-table-wrap"><table className="admin-table"><thead>{isTrackView?<tr><th>Name</th><th>Contact</th><th>Country</th><th>Track</th><th>Affiliation</th><th>Submitted</th><th>Email status</th><th>Actions</th></tr>:isSummitView?<tr><th>Name</th><th>Contact</th><th>Country</th><th>Package</th><th>IEEE status</th><th>Fee</th><th>Payment</th><th>Submitted</th><th>Actions</th></tr>:<tr><th>Team</th><th>Competition</th><th>Leader</th><th>Members</th><th>Project</th><th>Country</th><th>Submitted</th><th>Actions</th></tr>}</thead><tbody>{filtered.map(item=>isTrackView?<tr key={item.id}><td><strong>{item.name}</strong><small>{item.title}</small></td><td><a href={`mailto:${item.email}`}>{item.email}</a><small>{item.phone}</small></td><td>{item.country}</td><td>{item.track}</td><td>{item.affiliation||'—'}</td><td>{timestampText(item.submittedAt)||'—'}</td><td><span className={`email-state ${item.confirmationEmail?.status||'not-sent'}`}>{item.confirmationEmail?.status||'not sent'}</span></td><td><div className="admin-actions"><button className="admin-edit" onClick={()=>setEditing({...item})} disabled={Boolean(deletingId)}><Pencil/>Edit</button><button className="admin-delete" onClick={()=>void deleteRegistration(item)} disabled={Boolean(deletingId)} aria-label={`Delete registration for ${item.name}`}><Trash2/>{deletingId===item.id?'Deleting…':'Delete'}</button></div></td></tr>:isSummitView?<tr key={item.id}><td><strong>{item.name}</strong><small>{item.title} · {item.affiliation}</small></td><td><a href={`mailto:${item.email}`}>{item.email}</a><small>{item.phone}</small></td><td>{item.country}<small>{displayValue('residency',item.residency)}</small></td><td>{displayValue('attendancePackage',item.attendancePackage)}</td><td>{displayValue('ieeeMembership',item.ieeeMembership)}<small>{item.ieeeId||'No IEEE ID'}</small></td><td>{item.feeUsd===0?'Free':item.feeUsd!==undefined?`$${item.feeUsd}`:'—'}</td><td><span className={`email-state ${item.paymentStatus||'pending'}`}>{item.paymentStatus||'pending'}</span></td><td>{timestampText(item.submittedAt)||'—'}</td><td><div className="admin-actions"><button className="admin-edit" onClick={()=>setEditing({...item})} disabled={Boolean(deletingId)}><Pencil/>Edit</button><button className="admin-delete" onClick={()=>void deleteRegistration(item)} disabled={Boolean(deletingId)} aria-label={`Delete registration for ${item.name}`}><Trash2/>{deletingId===item.id?'Deleting…':'Delete'}</button></div></td></tr>:<tr key={item.id}><td><strong>{item.teamName}</strong><small>{item.institution}</small></td><td>{competitionLabels[item.competitionType||'']||item.competition}</td><td><strong>{item.name}</strong><a href={`mailto:${item.email}`}>{item.email}</a><small>{item.phone}</small></td><td><strong>{item.teamSize}</strong><small>{item.members?.map(member=>member.name).join(', ')}</small></td><td><strong>{item.projectTitle}</strong><small>{item.projectStage||item.status}</small></td><td>{item.country}</td><td>{timestampText(item.submittedAt)||'—'}</td><td><div className="admin-actions"><button className="admin-delete" onClick={()=>void deleteRegistration(item)} disabled={Boolean(deletingId)} aria-label={`Delete registration for ${item.teamName}`}><Trash2/>{deletingId===item.id?'Deleting…':'Delete'}</button></div></td></tr>)}</tbody></table>{!loading&&!filtered.length&&<div className="admin-empty"><FileSpreadsheet/><h2>No {isTrackView?'track':isSummitView?'summit':'student competition'} registrations match these filters.</h2></div>}</div>
    {editing&&<div className="admin-modal-backdrop" onMouseDown={()=>!savingEdit&&setEditing(null)}><section className="admin-edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-registration-title" onMouseDown={event=>event.stopPropagation()}><div className="admin-edit-heading"><div><span className="eyebrow">{isTrackView?'Track registration':'Summit registration'}</span><h2 id="edit-registration-title">Edit {editing.name}</h2><p>{editing.email} · The registration email cannot be changed.</p></div><button className="admin-modal-close" type="button" onClick={()=>setEditing(null)} disabled={savingEdit} aria-label="Close editor"><X/></button></div><form onSubmit={saveRegistrationEdits}><div className="admin-edit-grid"><label>Full name<input required value={editing.name} onChange={event=>updateEditing('name',event.target.value)}/></label><label>Title<input value={editing.title} onChange={event=>updateEditing('title',event.target.value)}/></label><label>Phone<input required value={editing.phone} onChange={event=>updateEditing('phone',event.target.value)}/></label><label>Country<input required value={editing.country} onChange={event=>updateEditing('country',event.target.value)}/></label><label>Affiliation<input value={editing.affiliation} onChange={event=>updateEditing('affiliation',event.target.value)}/></label><label>IEEE ID<input value={editing.ieeeId||''} onChange={event=>updateEditing('ieeeId',event.target.value)}/></label>{isTrackView?<><label>Date of birth<input type="date" value={editing.dateOfBirth||''} onChange={event=>updateEditing('dateOfBirth',event.target.value)}/></label><label>Gender<select value={editing.gender||''} onChange={event=>updateEditing('gender',event.target.value)}><option value="">Not specified</option><option value="male">Male</option><option value="female">Female</option><option value="prefer-not-to-say">Prefer not to say</option></select></label><label className="full">Selected track<select required value={editing.track||''} onChange={event=>updateEditing('track',event.target.value)}><option value="">Select a track</option>{trackOptions.map(option=><option key={option.slug} value={option.name}>{option.name}</option>)}</select></label></>:<><label>Residency<select value={editing.residency||''} onChange={event=>updateEditing('residency',event.target.value)}><option value="egyptian">Egyptian</option><option value="non-egyptian">Non-Egyptian</option></select></label><label>IEEE membership<select value={editing.ieeeMembership||''} onChange={event=>updateEditing('ieeeMembership',event.target.value)}><option value="member">IEEE member</option><option value="non-member">Not an IEEE member</option></select></label><label>Registration package<select value={editing.attendancePackage||''} onChange={event=>updateEditing('attendancePackage',event.target.value)}>{Object.entries(packageLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Fee (USD)<input type="number" min="0" step="1" value={editing.feeUsd??0} onChange={event=>updateEditing('feeUsd',Number(event.target.value))}/></label><label>Payment status<select value={editing.paymentStatus||'pending'} onChange={event=>updateEditing('paymentStatus',event.target.value)}><option value="pending">Pending</option><option value="paid">Paid</option><option value="waived">Waived</option><option value="cancelled">Cancelled</option></select></label><label className="full">Dietary or accessibility requirements<textarea rows={3} value={editing.dietaryOrAccessibility||''} onChange={event=>updateEditing('dietaryOrAccessibility',event.target.value)}/></label></>}</div><div className="admin-edit-actions"><button className="btn secondary" type="button" onClick={()=>setEditing(null)} disabled={savingEdit}>Cancel</button><button className="btn primary" type="submit" disabled={savingEdit}><Save/>{savingEdit?'Saving…':'Save changes'}</button></div></form></section></div>}
  </section></>;
}
