import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 8080;
const MC_DIR = path.join(__dirname, 'minecraft');
const SERVER_JAR = path.join(MC_DIR, 'server.jar');
const TCP_ADDRESS = 'metro.proxy.rlwy.net:22521';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'dist')));

let mcProcess = null;
let serverStatus = 'stopped';
let logs = [];
let clients = new Set();

function broadcast(data) {
  const msg = JSON.stringify(data);
  clients.forEach(ws => {
    if (ws.readyState === 1) ws.send(msg);
  });
}

function addLog(message) {
  const entry = `[${new Date().toLocaleTimeString('ru-RU')}] ${message}`;
  logs.push(entry);
  if (logs.length > 500) logs.shift();
  broadcast({ type: 'log', data: entry });
}

wss.on('connection', ws => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'status', data: serverStatus }));
  ws.send(JSON.stringify({ type: 'logs', data: logs }));
  ws.send(JSON.stringify({ type: 'tcp', data: TCP_ADDRESS }));
  ws.on('close', () => clients.delete(ws));
});

async function downloadServer() {
  if (!fs.existsSync(MC_DIR)) fs.mkdirSync(MC_DIR, { recursive: true });
  if (fs.existsSync(SERVER_JAR)) return true;
  
  addLog('Скачивание Minecraft 1.16.5...');
  const url = 'https://launcher.mojang.com/v1/objects/1b557e7b033b583cd9f66746b7a9ab1ec1673ced/server.jar';
  
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Download failed');
    const buffer = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(SERVER_JAR, buffer);
    fs.writeFileSync(path.join(MC_DIR, 'eula.txt'), 'eula=true');
    addLog('Minecraft 1.16.5 установлен');
    return true;
  } catch (e) {
    addLog('Ошибка скачивания: ' + e.message);
    return false;
  }
}

function startServer() {
  if (mcProcess) return { error: 'Сервер уже запущен' };
  
  serverStatus = 'starting';
  broadcast({ type: 'status', data: serverStatus });
  addLog('Запуск сервера...');
  addLog('IP для подключения: ' + TCP_ADDRESS);
  
  mcProcess = spawn('java', [
    '-Xmx768M',
    '-Xms512M',
    '-jar',
    'server.jar',
    'nogui'
  ], { cwd: MC_DIR });
  
  mcProcess.stdout.on('data', data => {
    const lines = data.toString().split('\n').filter(l => l.trim());
    lines.forEach(line => {
      addLog(line);
      if (line.includes('Done') && line.includes('For help')) {
        serverStatus = 'running';
        broadcast({ type: 'status', data: serverStatus });
        addLog('Сервер запущен! Подключайтесь: ' + TCP_ADDRESS);
      }
    });
  });
  
  mcProcess.stderr.on('data', data => {
    data.toString().split('\n').filter(l => l.trim()).forEach(addLog);
  });
  
  mcProcess.on('close', code => {
    mcProcess = null;
    serverStatus = 'stopped';
    broadcast({ type: 'status', data: serverStatus });
    addLog('Сервер остановлен (код: ' + code + ')');
  });
  
  mcProcess.on('error', err => {
    addLog('Ошибка: ' + err.message);
    mcProcess = null;
    serverStatus = 'stopped';
    broadcast({ type: 'status', data: serverStatus });
  });
  
  return { success: true };
}

function stopServer() {
  if (!mcProcess) return { error: 'Сервер не запущен' };
  addLog('Остановка сервера...');
  mcProcess.stdin.write('stop\n');
  return { success: true };
}

function sendCommand(cmd) {
  if (!mcProcess) return { error: 'Сервер не запущен' };
  mcProcess.stdin.write(cmd + '\n');
  addLog('> ' + cmd);
  return { success: true };
}

app.get('/api/status', (req, res) => {
  res.json({ status: serverStatus, tcp: TCP_ADDRESS, installed: fs.existsSync(SERVER_JAR) });
});

app.post('/api/install', async (req, res) => {
  const ok = await downloadServer();
  
  const props = `server-port=25565
gamemode=${req.body.gamemode || 'survival'}
difficulty=${req.body.difficulty || 'normal'}
max-players=${req.body.maxPlayers || 10}
pvp=${req.body.pvp !== false}
online-mode=false
level-seed=${req.body.seed || ''}
motd=MineHost Server
`;
  fs.writeFileSync(path.join(MC_DIR, 'server.properties'), props);
  res.json({ success: ok });
});

app.post('/api/start', (req, res) => res.json(startServer()));
app.post('/api/stop', (req, res) => res.json(stopServer()));
app.post('/api/command', (req, res) => res.json(sendCommand(req.body.command)));

app.get('/api/files', (req, res) => {
  const dir = path.join(MC_DIR, req.query.path || '');
  if (!fs.existsSync(dir)) return res.json([]);
  
  try {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    res.json(items.map(i => ({
      name: i.name,
      isDir: i.isDirectory(),
      path: path.join(req.query.path || '', i.name)
    })));
  } catch {
    res.json([]);
  }
});

app.get('/api/file', (req, res) => {
  const file = path.join(MC_DIR, req.query.path);
  if (!fs.existsSync(file)) return res.json({ error: 'Файл не найден' });
  try {
    res.json({ content: fs.readFileSync(file, 'utf8') });
  } catch {
    res.json({ error: 'Невозможно прочитать файл' });
  }
});

app.post('/api/file', (req, res) => {
  const file = path.join(MC_DIR, req.body.path);
  try {
    fs.writeFileSync(file, req.body.content);
    res.json({ success: true });
  } catch (e) {
    res.json({ error: e.message });
  }
});

app.post('/api/upload', (req, res) => {
  const file = path.join(MC_DIR, req.body.path);
  try {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(req.body.content, 'base64'));
    res.json({ success: true });
  } catch (e) {
    res.json({ error: e.message });
  }
});

app.delete('/api/file', (req, res) => {
  const file = path.join(MC_DIR, req.body.path);
  try {
    if (fs.statSync(file).isDirectory()) {
      fs.rmSync(file, { recursive: true });
    } else {
      fs.unlinkSync(file);
    }
    res.json({ success: true });
  } catch (e) {
    res.json({ error: e.message });
  }
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

server.listen(PORT, () => {
  console.log('MineHost running on port ' + PORT);
  if (!fs.existsSync(MC_DIR)) fs.mkdirSync(MC_DIR, { recursive: true });
});
