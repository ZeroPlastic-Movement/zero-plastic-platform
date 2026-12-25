// Stand-in for Google and the API, for the emulator test only.
const http=require('http'),crypto=require('crypto');let ch={},n=0;
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{
 const u=new URL(q.url,'http://x');const j=(o,s=200)=>{r.writeHead(s,{'content-type':'application/json'});r.end(JSON.stringify(o))};
 console.log(new Date().toISOString(),q.method,u.pathname,b.slice(0,90).replace(/code_verifier=[^&]*/,'code_verifier=..'));
 if(u.pathname==='/auth'){const p=u.searchParams,c='4/mock'+(++n);ch[c]=p.get('code_challenge');
  const to=x=>`${p.get('redirect_uri')}?state=${encodeURIComponent(p.get('state'))}&iss=https://accounts.google.com&${x}&scope=email%20profile%20openid&authuser=0&prompt=consent`;
  r.writeHead(200,{'content-type':'text/html'});return r.end(`<meta name=viewport content="width=device-width"><h1>Mock Google</h1><p><a style="font-size:30px" href="${to('code='+c)}">ALLOWIT</a><p><a style="font-size:30px" href="${to('error=access_denied')}">DENYIT</a>`)}
 if(u.pathname==='/token'){const p=new URLSearchParams(b);const h=crypto.createHash('sha256').update(p.get('code_verifier')||'').digest('base64url');
  const ok=ch[p.get('code')]&&h===ch[p.get('code')];delete ch[p.get('code')];return ok?j({access_token:'a',id_token:'mock-id',expires_in:3600,token_type:'Bearer',scope:'openid'}):j({error:'invalid_grant'},400)}
 if(u.pathname==='/auth/google')return JSON.parse(b).idToken==='mock-id'?j({tokens:{accessToken:'t',refreshToken:'r'},isNewUser:true,needsDetails:true}):j({error:{message:'bad token'}},401);
 if(u.pathname==='/auth/email/request-code')return j({resendAfterSeconds:60});
 if(u.pathname==='/auth/email/verify')return j({tokens:{accessToken:JSON.parse(b).email[0],refreshToken:'r'},isNewUser:true,needsDetails:true});
 const act=(q.headers.authorization||'').endsWith(' b');
 if(act&&u.pathname==='/users/me')return j({id:'u2',email:'b@example.com',name:'Test Volunteer',detailsCompleted:true,profile:{name:'Test Volunteer',volunteerType:'PROFESSIONAL'}});
 if(act&&u.pathname==='/clubs/me/state')return j({state:'ACTIVE',current:{clubName:'Colombo District Club'},club:{id:'c',name:'Colombo District Club',type:'DISTRICT'}});
 if(u.pathname==='/users/me')return j({id:'u1',email:'a@example.com',name:null,detailsCompleted:false});
 if(u.pathname==='/clubs/me/state')return j({state:'NONE'});
 j({error:{message:'nope'}},404)})}).listen(9000,'0.0.0.0');
