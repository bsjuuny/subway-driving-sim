import { FONT } from './textures.js';
// Photo-derived hierarchy, not manufacturer firmware. All values come from the existing simulation.
const mono='"Consolas",monospace';
function text(c,s,x,y,size=16,color='#e7e7d8',align='left',numeric=false){c.fillStyle=color;c.font=`500 ${size}px ${numeric?mono:FONT}`;c.textAlign=align;c.fillText(s,x,y);}
export function drawATC(c,st){
  c.fillStyle='#080b0c';c.fillRect(0,0,512,384);if(!(st.sys.bat&&st.sys.key))return;
  c.fillStyle='#353a3b';c.fillRect(0,0,512,384);
  text(c,'ATS  ATC',14,24,13);text(c,'차상신호',120,24,13);c.fillStyle='#c7bc50';c.beginPath();c.arc(269,20,15,0,Math.PI*2);c.fill();text(c,'YY',269,26,14,'#30352b','center');
  for(let i=0;i<4;i++){c.fillStyle=i===1?'#62cd40':'#6b716c';c.fillRect(15+i*24,35,8,7);}
  const x=236,y=260,r=160,a=v=>Math.PI*.75+Math.PI*1.5*Math.max(0,Math.min(1,v/120));
  c.lineWidth=3;c.strokeStyle='#e5e6d9';c.beginPath();c.arc(x,y,r,a(0),a(120));c.stroke();
  c.lineWidth=7;c.strokeStyle='#b93133';c.beginPath();c.arc(x,y,r-8,a(0),a(st.limit));c.stroke();
  for(let v=0;v<=120;v+=5){const t=a(v),major=v%20===0;c.strokeStyle='#e2e1d5';c.lineWidth=major?2:1;c.beginPath();c.moveTo(x+Math.cos(t)*(r-3),y+Math.sin(t)*(r-3));c.lineTo(x+Math.cos(t)*(r-(major?16:9)),y+Math.sin(t)*(r-(major?16:9)));c.stroke();if(major)text(c,v,x+Math.cos(t)*(r-32),y+Math.sin(t)*(r-32)+5,16,'#e7e6db','center',true);}
  text(c,'제한속도',x,160,20,'#f4f5ee','center');text(c,Math.round(st.limit),x,210,52,'#ff9992','center',true);
  text(c,'현재속도',x,235,20,'#f4f5ee','center');text(c,Math.round(st.v),x,286,56,'#b3f486','center',true);text(c,'km/h',x,306,16,'#d7ded2','center',true);
  for(const [i,label] of ['속도','출입문','전원','제동'].entries()){const yy=88+i*55,active=i===(st.page||0);c.fillStyle=active?'#d5c57c':'#414c4b';c.fillRect(418,yy-19,75,38);text(c,label,455,yy+6,19,active?'#15201c':'#f4f6ed','center');}
  c.strokeStyle='#c2c7b7';c.strokeRect(179,327,60,24);text(c,st.rev<0?'후진':st.rev>0?'전진':'중립',209,345,14,'#e3e6d7','center');
  c.fillStyle=st.atc?'#b34838':'#53b92e';c.fillRect(251,327,65,24);text(c,st.atc?'ATC':'정상',283,345,14,'#eaf6e4','center');
  text(c,st.notch,14,368,15);text(c,st.next+' '+st.dist,498,368,13,'#cbd0c5','right');
  if(st.page>0){
    c.fillStyle='#26353e';c.fillRect(26,67,380,248);
    const list=st.page===1?[['좌측 문',st.doorsL.every(v=>v===0)?'닫힘':'열림'],['우측 문',st.doorsR.every(v=>v===0)?'닫힘':'열림'],['PSD',st.psdClosed?'닫힘':'열림'],['정차점',st.dist]]:st.page===2?[['배터리',st.sys.bat?'투입':'차단'],['운전실 키',st.sys.key?'선택':'미선택'],['판토그래프',st.sys.panto>=1?'상승':'하강'],['주차단기',st.sys.hscb?'투입':'차단']]:[['제어 단계',st.notch],['주공기',Math.round(st.sys.mr)+' kPa'],['제동통',Math.round(st.sys.bc)+' kPa'],['비상제동',st.sys.eb?'체결':'해제']];
    text(c,['속도','출입문','전원','제동'][st.page]+' · 게임 정보',40,100,18);
    list.forEach(([a,b],i)=>{text(c,a,42,146+i*45,16);text(c,b,389,146+i*45,18,'#9ada7c','right');});
  }
}
export function drawTCMS(c,st){
  c.fillStyle='#050a0b';c.fillRect(0,0,512,384);const y=st.sys;if(!y.bat)return;
  c.fillStyle='#34424b';c.fillRect(0,0,512,384);c.fillStyle='#8b926b';c.fillRect(0,0,512,29);
  text(c,['열차 종합 정보','출입문 상태','전원·조명 상태','제동 상태','운행·방송 정보'][st.page||0],10,21,16,'#111b18');text(c,st.clock,501,21,14,'#111b18','right',true);
  const stateColor=ok=>ok?'#81d74b':'#dbad5c';
  for(let i=0;i<10;i++){const x=10+i*50;c.fillStyle='#7f9fa9';c.fillRect(x,52,44,32);c.strokeStyle='#dddac9';c.strokeRect(x,52,44,32);text(c,i+1,x+22,48,12,'#f1ead4','center',true);c.fillStyle=stateColor(st.doorsL[i]===0);c.fillRect(x+3,61,15,15);c.fillStyle=stateColor(st.doorsR[i]===0);c.fillRect(x+26,61,15,15);c.fillStyle=st.inStation?stateColor(st.psd[i]===0):'#637278';c.fillRect(x+26,89,15,6);}
  let rows=[['운전실',y.key?'선택':'미선택',y.key],['판토그래프',y.panto>=1?'상승':'하강',y.panto>=1],['주차단기',y.hscb?'투입':'차단',y.hscb],['보조전원',y.siv>=1?'정상':'정지',y.siv>=1],['주공기 압력',Math.round(y.mr)+' kPa',y.mr>=500],['제동통 압력',Math.round(y.bc)+' kPa',true],['주차제동',y.pb?'체결':'완해',!y.pb],['제동시험',y.brakeTested?'완료':'미시행',y.brakeTested],['전조등',y.head?'켜짐':'꺼짐',y.head],['스크린도어',st.psdOk?'연동':'대기',st.psdOk]];
  const status=(label,on,a='켜짐',b='꺼짐')=>[label,on?a:b,!!on];
  if(st.page===1)rows=[status('좌측 문',st.doorsL.every(v=>v===0),'닫힘','열림'),status('우측 문',st.doorsR.every(v=>v===0),'닫힘','열림'),status('PSD',st.psdClosed,'닫힘','열림'),status('PSD 연동',st.psdOk,'연동','대기'),['다음 역',st.next,true],['남은 거리',st.dist,true]];
  if(st.page===2)rows=[status('배터리',y.bat,'투입','차단'),status('운전실 키',y.key,'선택','미선택'),...rows.slice(1,4),status('전조등',y.head),status('객실등',y.light),status('운전실등',st.cablight),status('와이퍼',y.wiper)];
  if(st.page===3)rows=[...rows.slice(4,8),status('비상제동',y.eb,'체결','해제'),status('ATC 제동',st.atc,'동작','정상'),['제어 단계',st.notch,true],['가속도',st.acc.toFixed(2),true],['방향',st.rev<0?'후진':st.rev>0?'전진':'중립',true]];
  if(st.page===4)rows=[['다음 역',st.next,true],['남은 거리',st.dist,true],status('자동운전',st.auto),['방송 음량',Math.round((st.paVolume??.8)*100)+'%',true],status('방송',st.paActive,'재생','대기')];
  rows.forEach(([label,value,ok],i)=>{const x=10+(i%2)*252,yy=123+Math.floor(i/2)*39;c.fillStyle='#192931';c.fillRect(x,yy-18,239,32);text(c,label,x+6,yy+5,19,'#f4f5ee');text(c,value,x+231,yy+5,20,stateColor(ok),'right');});
  text(c,st.dest||'오이도',12,338,16);text(c,st.acc.toFixed(2)+' m/s²',500,338,14,'#e1e3d7','right',true);
  for(let i=0;i<5;i++){const active=i===(st.page||0);c.fillStyle=active?'#d5c57c':'#404f57';c.fillRect(5+i*102,354,96,27);text(c,['종합','출입문','전원','제동','정보'][i],53+i*102,374,18,active?'#15201c':'#f4f6ed','center');}
}
export function drawPressure(c,sys){
  c.clearRect(0,0,512,512);c.fillStyle='#e8e1cd';c.beginPath();c.arc(256,256,253,0,Math.PI*2);c.fill();
  const a=p=>Math.PI*.75+Math.PI*1.5*Math.max(0,Math.min(1,p/1200));
  for(let v=0;v<=1200;v+=20){const t=a(v),major=v%200===0;c.strokeStyle='#292d2b';c.lineWidth=major?4:2;c.beginPath();c.moveTo(256+Math.cos(t)*229,256+Math.sin(t)*229);c.lineTo(256+Math.cos(t)*(major?207:218),256+Math.sin(t)*(major?207:218));c.stroke();if(major)text(c,v/100,256+Math.cos(t)*183,256+Math.sin(t)*183+10,27,'#262b28','center',true);}
  text(c,'복식 압력계',256,183,22,'#333731','center');text(c,'×100 kPa',256,216,21,'#333731','center',true);text(c,'MR  주공기',256,324,20,'#222723','center');text(c,'BC  제동통',256,353,20,'#ae3330','center');
  for(const [p,col,len] of [[sys.mr,'#252c2b',202],[sys.bc,'#b63932',179]]){const t=a(Number.isFinite(p)?p:0);c.strokeStyle=col;c.lineWidth=7;c.lineCap='round';c.beginPath();c.moveTo(256-Math.cos(t)*35,256-Math.sin(t)*35);c.lineTo(256+Math.cos(t)*len,256+Math.sin(t)*len);c.stroke();}
  c.fillStyle='#343a36';c.beginPath();c.arc(256,256,15,0,Math.PI*2);c.fill();c.lineCap='butt';
}
