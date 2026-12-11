import { FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { ArrowRight, BrainCircuit, CheckCircle2, Code2, Lightbulb, Send, ShieldCheck, Trophy, Users } from 'lucide-react';
import { db, storage } from './components/config/firebase';
import { countries } from './App';
import './student-competitions.css';

type CompetitionKey = 'football-ai' | 'cybersecurity-ai' | 'innovation-exhibition';
type MemberDraft = { name:string; email:string; phone:string; academicStatus:string; institution:string; identityFile:File|null };

const competitionOptions = [
  {
    key:'football-ai' as const,
    name:'KORATECH — AI in Football Hackathon',
    shortName:'KORATECH',
    description:'Develop an AI-powered solution for football performance, coaching, scouting, officiating, fan engagement, safety, or operations.',
    icon:Trophy,
    accent:'green',
  },
  {
    key:'cybersecurity-ai' as const,
    name:'AI in Cybersecurity Hackathon',
    shortName:'Cybersecurity AI',
    description:'Design a responsible AI solution that strengthens prevention, detection, investigation, response, awareness, or digital resilience.',
    icon:ShieldCheck,
    accent:'blue',
  },
  {
    key:'innovation-exhibition' as const,
    name:'AI Innovation Exhibition',
    shortName:'Innovation Exhibition',
    description:'Showcase a working AI-based project, prototype, research demonstrator, or socially impactful innovation to the regional community.',
    icon:Lightbulb,
    accent:'orange',
  },
];

const emptyMember = ():MemberDraft => ({name:'',email:'',phone:'',academicStatus:'',institution:'',identityFile:null});
const allowedIdentityTypes=['application/pdf','image/jpeg','image/png'];
const maximumIdentityFileSize=5*1024*1024;
// Manual switch: submissions remain open while the published deadline announcement stays unchanged.
const projectRegistrationOpen=true;

export default function StudentCompetitions(){
  const [selected,setSelected]=useState<CompetitionKey>('football-ai');
  const [teamSize,setTeamSize]=useState(2);
  const [members,setMembers]=useState<MemberDraft[]>([emptyMember(),emptyMember()]);
  const [status,setStatus]=useState<'idle'|'sending'|'success'|'error'>('idle');
  const [message,setMessage]=useState('');
  const selectedCompetition=useMemo(()=>competitionOptions.find(option=>option.key===selected)!,[selected]);
  const isClosed=!projectRegistrationOpen;

  function resizeTeam(size:number){
    const safeSize=Math.min(6,Math.max(2,size));
    setTeamSize(safeSize);
    setMembers(current=>Array.from({length:safeSize},(_,index)=>current[index]||emptyMember()));
  }
  function updateMember(index:number,field:keyof MemberDraft,value:string|File|null){
    setMembers(current=>current.map((member,memberIndex)=>memberIndex===index?{...member,[field]:value}:member));
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(isClosed){setStatus('error');setMessage('Project registration closed on 10 December 2026 at 11:59 PM Cairo time.');return;}
    const formElement=event.currentTarget;
    const form=new FormData(formElement);
    const leaderEmail=members[0].email.trim().toLowerCase();
    if(members.some(member=>!member.name.trim()||!member.email.trim()||!member.phone.trim()||!member.academicStatus||!member.institution.trim()||!member.identityFile)){
      setStatus('error');setMessage('Please complete the details for every team member.');return;
    }
    const invalidFile=members.find(member=>member.identityFile&&(!allowedIdentityTypes.includes(member.identityFile.type)||member.identityFile.size>maximumIdentityFileSize));
    if(invalidFile){setStatus('error');setMessage('Each identity document must be a PDF, JPG, or PNG file no larger than 5 MB.');return;}
    setStatus('sending');setMessage('');
    try{
      const teamId=encodeURIComponent(`${leaderEmail}__${selected}`);
      const uploadedMembers=await Promise.all(members.map(async(member,index)=>{
        const file=member.identityFile!;
        const extension=file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g,'')||'file';
        const path=`student-identity-documents/${teamId}/member-${index+1}-${Date.now()}.${extension}`;
        await uploadBytes(ref(storage,path),file,{contentType:file.type,customMetadata:{teamId,competitionType:selected,memberNumber:String(index+1),programYear:'2026'}});
        return {name:member.name.trim(),email:member.email.trim().toLowerCase(),phone:member.phone.trim(),academicStatus:member.academicStatus,institution:member.institution.trim(),role:index===0?'Team leader':'Team member',identityDocument:{storagePath:path,originalName:file.name,contentType:file.type,size:file.size}};
      }));
      const submission={competitionType:selected,competition:selectedCompetition.name,teamName:String(form.get('teamName')||'').trim(),teamSize,members:uploadedMembers,name:members[0].name.trim(),email:leaderEmail,phone:members[0].phone.trim(),country:String(form.get('country')||''),institution:String(form.get('institution')||'').trim(),projectTitle:String(form.get('projectTitle')||'').trim(),projectSummary:String(form.get('projectSummary')||'').trim(),aiApproach:String(form.get('aiApproach')||'').trim(),problemStatement:String(form.get('problemStatement')||'').trim(),footballArea:selected==='football-ai'?String(form.get('footballArea')||''):'',cybersecurityArea:selected==='cybersecurity-ai'?String(form.get('cybersecurityArea')||''):'',dataAndEthics:selected!=='innovation-exhibition'?String(form.get('dataAndEthics')||'').trim():'',projectStage:selected==='innovation-exhibition'?String(form.get('projectStage')||''):'',demonstrationNeeds:selected==='innovation-exhibition'?String(form.get('demonstrationNeeds')||'').trim():'',projectLink:String(form.get('projectLink')||'').trim(),consent:form.get('consent')==='on',status:'submitted',submittedAt:serverTimestamp(),programYear:2026};
      await setDoc(doc(db,'student-competitions-2026',teamId),submission);
      formElement.reset();setTeamSize(2);setMembers([emptyMember(),emptyMember()]);setStatus('success');
      setMessage(`Your team application for the ${selectedCompetition.name} has been received.`);
    }catch(error){
      console.error('Student competition registration failed',error);
      setStatus('error');setMessage('The team registration could not be completed. Please try again or contact the Caravan team.');
    }
  }

  return <>
    <section className="student-competition-hero"><div className="container"><span className="eyebrow light">Student challenges · AI Caravan Summit</span><h1>Build together. Compete responsibly. Showcase what AI can do.</h1><p>Team registrations are open for high-school students, university students, graduate students, and recent graduates. Choose one challenge or present your AI innovation to the regional community.</p><div className="student-hero-facts"><span><Users/><b>2–6</b><small>members per team</small></span><span><Trophy/><b>17–18 Dec</b><small>competition days</small></span><span><BrainCircuit/><b>Cairo</b><small>AI Caravan Summit</small></span><span><CheckCircle2/><b>10 Dec</b><small>registration deadline</small></span></div></div></section>
    <section className="section container competition-intro"><div className="section-heading"><span className="eyebrow">Choose your opportunity</span><h2>Two hackathons. One innovation exhibition.</h2><p>Teams may submit one application for the option that best matches their project and interests.</p></div><div className="competition-card-grid">{competitionOptions.map(option=>{const Icon=option.icon;return <button type="button" key={option.key} className={`${option.accent} ${selected===option.key?'selected':''}`} onClick={()=>setSelected(option.key)}><span className="competition-icon"><Icon/></span><small>{option.key==='innovation-exhibition'?'Project showcase':'Hackathon'}</small><h3>{option.name}</h3><p>{option.description}</p><b>{selected===option.key?<><CheckCircle2/> Selected</>:<>Choose this option <ArrowRight/></>}</b></button>})}</div></section>
    <section className="section soft"><div className="container student-registration-layout"><aside><span className="eyebrow">Team application</span><h2>{selectedCompetition.name}</h2><p>{selectedCompetition.description}</p><div className="student-guidance"><h3>Before you submit</h3>{['Form a team of 2–6 eligible students or graduate students.','Nominate one member as the primary team leader and contact.','Describe the problem, proposed AI approach, and expected value clearly.','Provide links only when they are ready for reviewers to access.'].map(item=><span key={item}><CheckCircle2/>{item}</span>)}</div><Link className="text-link" to="/contact">Ask the Caravan team a question <ArrowRight/></Link></aside>
      <form className="registration-form student-competition-form" onSubmit={submit}><div className="form-heading"><span>{selectedCompetition.shortName}</span><h2>Register your team</h2><p>{isClosed?'Project registration closed on 10 December 2026.':'Fields marked * are required. Registration closes 10 December 2026 at 11:59 PM Cairo time.'}</p></div><div className={`project-deadline ${isClosed?'closed':''}`}><strong>{isClosed?'Registration closed':'Registration open'}</strong><span>{isClosed?'The application deadline has passed.':'Submit your complete team application by 10 December 2026.'}</span></div>
        <label>Competition or exhibition *<select value={selected} onChange={event=>setSelected(event.target.value as CompetitionKey)}>{competitionOptions.map(option=><option value={option.key} key={option.key}>{option.name}</option>)}</select></label>
        <div className="form-row"><label>Team name *<input name="teamName" required maxLength={100}/></label><label>Number of team members *<select value={teamSize} onChange={event=>resizeTeam(Number(event.target.value))}>{[2,3,4,5,6].map(size=><option value={size} key={size}>{size} members</option>)}</select></label></div>
        <div className="form-row"><label>Team country *<select name="country" required defaultValue=""><option value="" disabled>Select country</option>{countries.map(country=><option key={country}>{country}</option>)}</select></label><label>School, university, or institution *<input name="institution" required/></label></div>
        <fieldset className="team-members"><legend>Team members</legend><p>The first participant is the team leader and primary contact. Every member must provide a phone number and one identity document.</p>{members.map((member,index)=><div className="team-member-card" key={index}><div className="team-member-heading"><strong>{index===0?'Team leader':`Team member ${index+1}`}</strong><span>{index+1} of {teamSize}</span></div><div className="form-row"><label>Full name *<input required value={member.name} onChange={event=>updateMember(index,'name',event.target.value)} autoComplete={index===0?'name':'off'}/></label><label>Email address *<input required type="email" value={member.email} onChange={event=>updateMember(index,'email',event.target.value)} autoComplete={index===0?'email':'off'}/></label></div><div className="form-row"><label>Phone number *<input required type="tel" value={member.phone} onChange={event=>updateMember(index,'phone',event.target.value)} autoComplete={index===0?'tel':'off'}/></label><label>Academic status *<select required value={member.academicStatus} onChange={event=>updateMember(index,'academicStatus',event.target.value)}><option value="" disabled>Select status</option><option>High-school student</option><option>Undergraduate student</option><option>Graduate student</option><option>Recent graduate</option></select></label></div><label>School, university, or institution *<input required value={member.institution} onChange={event=>updateMember(index,'institution',event.target.value)}/></label><label className="identity-upload">National ID or birth certificate *<input required type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={event=>updateMember(index,'identityFile',event.target.files?.[0]||null)}/><small>Private PDF, JPG, or PNG · Maximum 5 MB. Use a birth certificate when a national ID is not available.</small></label></div>)}</fieldset>
        <fieldset className="project-details"><legend>Project details</legend><label>Project title *<input name="projectTitle" required maxLength={140}/></label><label>Problem or opportunity *<textarea name="problemStatement" required rows={4} placeholder="What problem will your team address, and who benefits?"/></label><label>Proposed solution *<textarea name="projectSummary" required rows={5} placeholder="Describe the concept, expected outcome, and what your team will build or demonstrate."/></label><label>AI approach and technologies *<textarea name="aiApproach" required rows={4} placeholder="Explain the AI methods, models, tools, data, or platforms you expect to use."/></label>
          {selected==='football-ai'&&<><label>Football application area *<select name="footballArea" required defaultValue=""><option value="" disabled>Select an area</option><option>Player performance and injury prevention</option><option>Coaching and tactical analysis</option><option>Scouting and talent identification</option><option>Officiating and match operations</option><option>Fan engagement and media</option><option>Club, venue, or event operations</option><option>Other football application</option></select></label><label>Data, fairness, and responsible use *<textarea name="dataAndEthics" required rows={3} placeholder="Describe expected data sources and how the team will address consent, privacy, fairness, and safe use."/></label></>}
          {selected==='cybersecurity-ai'&&<><label>Cybersecurity application area *<select name="cybersecurityArea" required defaultValue=""><option value="" disabled>Select an area</option><option>Threat or anomaly detection</option><option>Phishing, fraud, or social engineering</option><option>Vulnerability and risk management</option><option>Incident investigation and response</option><option>Security awareness and education</option><option>Privacy and identity protection</option><option>Other cybersecurity application</option></select></label><label>Safety, data, and ethical testing *<textarea name="dataAndEthics" required rows={3} placeholder="Explain the safe test environment, permitted data, privacy controls, and how misuse will be prevented."/></label></>}
          {selected==='innovation-exhibition'&&<><label>Current project stage *<select name="projectStage" required defaultValue=""><option value="" disabled>Select project stage</option><option>Concept with visual demonstration</option><option>Early prototype</option><option>Working prototype</option><option>Pilot or deployed project</option><option>Research demonstrator</option></select></label><label>Exhibition and demonstration requirements *<textarea name="demonstrationNeeds" required rows={3} placeholder="Describe the space, table, electricity, internet, display, or other setup needed to demonstrate the project."/></label></>}
          <label>Project, repository, or demonstration link <span>(optional)</span><input name="projectLink" type="url" placeholder="https://"/></label>
        </fieldset>
        <div className="identity-privacy-note"><ShieldCheck/><span><strong>Private identity verification</strong>Identity documents are collected only to verify participant eligibility and will be accessible only to the authorized Caravan administrator.</span></div><label className="consent"><input type="checkbox" name="consent" required/><span>We confirm that the information is accurate, the work is our team’s own, and the Caravan may securely process the submitted identity documents for eligibility verification and contact the team about evaluation and event logistics. *</span></label>
        {message&&<div className={`form-message ${status}`}>{message}</div>}<button className="btn primary full" disabled={isClosed||status==='sending'}>{status==='sending'?'Submitting team application…':isClosed?'Project registration closed':'Submit team application'} <Send/></button><small>Project registration closes 10 December 2026 at 11:59 PM Cairo time.</small>
      </form></div></section>
  </>;
}
