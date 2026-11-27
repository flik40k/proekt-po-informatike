// SchoolAI: dependency-free Node.js server. API key stays on the server.
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');
const ROOT = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const MODEL = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
const TYPES = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon' };
const recent = new Map();
function reply(res,status,body){ const data=JSON.stringify(body);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data); }
async function readJson(req){let data='';for await (const chunk of req){data+=chunk;if(data.length>120000)throw new Error('Слишком длинный запрос');}return JSON.parse(data);}
const instruction = `Ты — Умник, дружелюбный образовательный ИИ-помощник для школьников 1–11 классов. Отвечай на русском языке. Подбирай уровень объяснений по указанному классу и предмету. Проверяй арифметику и логику; если условие неполное, попроси уточнить. Для задач показывай исходные данные, основные шаги решения и четкий ответ, используй понятные формулы. Для гуманитарных предметов объясняй структурированно и приводь примеры. Если ученик просит подсказку, не выдавай сразу финальный ответ, а направляй. Не выдумывай проверенные источники или цитаты. В математике пиши формулы обычным текстом или в LaTeX ($...$ и $$...$$). Не используй HTML. Не собирай личные данные учащихся.`;
const server = http.createServer(async (req,res)=>{
  try {
    const url = new URL(req.url,'http://localhost');
    if(url.pathname==='/api/status' && req.method==='GET')return reply(res,200,{configured:!!process.env.OPENAI_API_KEY,model:MODEL});
    if(url.pathname==='/api/chat' && req.method==='POST'){
      if(!process.env.OPENAI_API_KEY)return reply(res,503,{error:'ИИ пока не подключён. Укажите OPENAI_API_KEY в настройках сервера.'});
      const ip = req.socket.remoteAddress || 'unknown'; const now=Date.now();const prev=(recent.get(ip)||[]).filter(t=>now-t<60000); if(prev.length>=18)return reply(res,429,{error:'Слишком много запросов. Попробуйте через минуту.'});prev.push(now);recent.set(ip,prev);if(recent.size>5000)recent.clear();
      let body;try{body=await readJson(req);}catch{return reply(res,400,{error:'Некорректный запрос.'});}
      const {messages,subject,grade,mode}=body;
      if(!Array.isArray(messages)||!messages.length||messages.length>30||messages.some(m=>!['user','assistant'].includes(m?.role)||typeof m?.content!=='string'||m.content.length>9000))return reply(res,400,{error:'Неверный формат сообщений.'});
      const safeSubject=String(subject||'Общий').slice(0,60),safeGrade=String(grade||'7').slice(0,8),safeMode=['step','short','hint'].includes(mode)?mode:'step';
      const modeText={step:'Объясняй подробно, по шагам.',short:'Отвечай кратко, но правильно.',hint:'Дай только подсказки, чтобы ученик мог решить самостоятельно.'}[safeMode];
      const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),45000);
      try{
        const api=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Authorization':`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:MODEL,instructions:`${instruction}\nТекущий предмет: ${safeSubject}. Класс: ${safeGrade}. Режим: ${modeText}`,input:messages.slice(-20).map(m=>({role:m.role,content:m.content})),max_output_tokens:1800,store:false}),signal:controller.signal});
        const out=await api.json().catch(()=>({}));
        if(!api.ok){console.error('OpenAI API error',api.status,JSON.stringify(out).slice(0,250));return reply(res,502,{error:api.status===401?'Ошибка API-ключа. Проверьте настройки сервера.':'Не удалось получить ответ ИИ. Попробуйте ещё раз.'});}
        const answer=(out.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n').trim();
        return reply(res,200,{answer:answer||'Не удалось сформировать ответ. Попробуйте переформулировать вопрос.'});
      }finally{clearTimeout(timeout);}
    }
    if(req.method!=='GET')return reply(res,405,{error:'Метод не поддерживается.'});
    const pathname=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname);const filename=path.resolve(ROOT,'.'+pathname);
    if(!filename.startsWith(ROOT+path.sep))return reply(res,403,{error:'Доступ запрещён.'});
    const data=await fs.readFile(filename);res.writeHead(200,{'Content-Type':TYPES[path.extname(filename)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});res.end(data);
  }catch(e){if(e.code==='ENOENT')return reply(res,404,{error:'Не найдено'});console.error(e);reply(res,500,{error:'Ошибка сервера.'});}
});
server.listen(PORT,()=>console.log(`SchoolAI: http://localhost:${PORT} | ${process.env.OPENAI_API_KEY?'API configured':'API key missing'}`));
