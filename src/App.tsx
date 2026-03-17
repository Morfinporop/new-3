import { useState, useEffect, useRef } from 'react'

type Tab = 'console' | 'files' | 'settings' | 'create'
type Status = 'stopped' | 'starting' | 'running'

interface FileItem {
  name: string
  isDir: boolean
  path: string
}

export default function App() {
  const [tab, setTab] = useState<Tab>('console')
  const [status, setStatus] = useState<Status>('stopped')
  const [logs, setLogs] = useState<string[]>([])
  const [cmd, setCmd] = useState('')
  const [tcp, setTcp] = useState('')
  const [installed, setInstalled] = useState(false)
  const [files, setFiles] = useState<FileItem[]>([])
  const [currentPath, setCurrentPath] = useState('')
  const [editFile, setEditFile] = useState<{path: string, content: string} | null>(null)
  const [settings, setSettings] = useState({gamemode: 'survival', difficulty: 'normal', maxPlayers: 10, pvp: true, seed: ''})
  const logsRef = useRef<HTMLDivElement>(null)
  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    fetch('/api/status').then(r => r.json()).then(d => {
      setStatus(d.status)
      setTcp(d.tcp)
      setInstalled(d.installed)
    })
    
    const ws = new WebSocket(`wss://${location.host}`)
    wsRef.current = ws
    
    ws.onmessage = e => {
      const msg = JSON.parse(e.data)
      if (msg.type === 'status') setStatus(msg.data)
      if (msg.type === 'logs') setLogs(msg.data)
      if (msg.type === 'log') setLogs(p => [...p, msg.data])
      if (msg.type === 'tcp') setTcp(msg.data)
    }
    
    return () => ws.close()
  }, [])

  useEffect(() => {
    if (logsRef.current) logsRef.current.scrollTop = logsRef.current.scrollHeight
  }, [logs])

  useEffect(() => {
    if (tab === 'files') loadFiles(currentPath)
  }, [tab, currentPath])

  const loadFiles = (p: string) => {
    fetch('/api/files?path=' + encodeURIComponent(p)).then(r => r.json()).then(setFiles)
  }

  const createServer = () => {
    fetch('/api/install', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(settings)
    }).then(r => r.json()).then(d => {
      if (d.success) {
        setInstalled(true)
        setTab('console')
      }
    })
  }

  const start = () => fetch('/api/start', {method: 'POST'})
  const stop = () => fetch('/api/stop', {method: 'POST'})
  
  const sendCmd = () => {
    if (!cmd.trim()) return
    fetch('/api/command', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({command: cmd})
    })
    setCmd('')
  }

  const openFile = (f: FileItem) => {
    if (f.isDir) {
      setCurrentPath(f.path)
    } else {
      fetch('/api/file?path=' + encodeURIComponent(f.path)).then(r => r.json()).then(d => {
        if (d.content !== undefined) setEditFile({path: f.path, content: d.content})
      })
    }
  }

  const saveFile = () => {
    if (!editFile) return
    fetch('/api/file', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(editFile)
    }).then(() => setEditFile(null))
  }

  const deleteFile = (p: string) => {
    fetch('/api/file', {
      method: 'DELETE',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({path: p})
    }).then(() => loadFiles(currentPath))
  }

  const goUp = () => {
    const parts = currentPath.split('/').filter(Boolean)
    parts.pop()
    setCurrentPath(parts.join('/'))
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="logo">
          <img src="https://i.pinimg.com/474x/9f/ec/7d/9fec7dff793a56ad550d17e1a0c26031.jpg" alt="MineHost" />
          <span>MineHost</span>
        </div>
        <nav>
          <button className={tab === 'console' ? 'active' : ''} onClick={() => setTab('console')}>Консоль</button>
          <button className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>Файлы</button>
          <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Настройки</button>
          {!installed && <button className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>Создать</button>}
        </nav>
      </aside>

      <main className="content">
        {tab === 'console' && (
          <div className="console-panel">
            <div className="console-header">
              <div className="server-info">
                <div className="status-row">
                  <span className={`status-dot ${status}`}></span>
                  <span className="status-text">{status === 'running' ? 'Работает' : status === 'starting' ? 'Запускается' : 'Остановлен'}</span>
                </div>
                <div className="tcp-info">
                  <span className="label">IP:</span>
                  <span className="value">{tcp}</span>
                  <button className="copy-btn" onClick={() => navigator.clipboard.writeText(tcp)}>Копировать</button>
                </div>
              </div>
              <div className="server-controls">
                {status === 'stopped' && installed && <button className="btn start" onClick={start}>Запустить</button>}
                {status === 'running' && <button className="btn stop" onClick={stop}>Остановить</button>}
                {status === 'starting' && <button className="btn loading" disabled>Запускается...</button>}
                {!installed && <button className="btn create" onClick={() => setTab('create')}>Создать сервер</button>}
              </div>
            </div>
            <div className="console-logs" ref={logsRef}>
              {logs.map((l, i) => <div key={i} className="log-line">{l}</div>)}
            </div>
            <div className="console-input">
              <input 
                value={cmd} 
                onChange={e => setCmd(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendCmd()}
                placeholder="Введите команду..."
                disabled={status !== 'running'}
              />
              <button onClick={sendCmd} disabled={status !== 'running'}>Отправить</button>
            </div>
          </div>
        )}

        {tab === 'files' && (
          <div className="files-panel">
            <div className="files-header">
              <span className="path">/{currentPath}</span>
              {currentPath && <button className="back-btn" onClick={goUp}>Назад</button>}
            </div>
            <div className="files-list">
              {files.map(f => (
                <div key={f.path} className="file-item">
                  <span className="file-icon">{f.isDir ? '[D]' : '[F]'}</span>
                  <span className="file-name" onClick={() => openFile(f)}>{f.name}</span>
                  <button className="del-btn" onClick={() => deleteFile(f.path)}>X</button>
                </div>
              ))}
              {files.length === 0 && <div className="empty">Папка пуста</div>}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="settings-panel">
            <h2>Настройки сервера</h2>
            <div className="setting-row">
              <label>Режим игры</label>
              <select value={settings.gamemode} onChange={e => setSettings({...settings, gamemode: e.target.value})}>
                <option value="survival">Выживание</option>
                <option value="creative">Творческий</option>
                <option value="adventure">Приключение</option>
                <option value="spectator">Наблюдатель</option>
              </select>
            </div>
            <div className="setting-row">
              <label>Сложность</label>
              <select value={settings.difficulty} onChange={e => setSettings({...settings, difficulty: e.target.value})}>
                <option value="peaceful">Мирная</option>
                <option value="easy">Легкая</option>
                <option value="normal">Нормальная</option>
                <option value="hard">Сложная</option>
              </select>
            </div>
            <div className="setting-row">
              <label>Макс. игроков</label>
              <input type="number" value={settings.maxPlayers} onChange={e => setSettings({...settings, maxPlayers: +e.target.value})} />
            </div>
            <div className="setting-row">
              <label>PVP</label>
              <input type="checkbox" checked={settings.pvp} onChange={e => setSettings({...settings, pvp: e.target.checked})} />
            </div>
            <div className="setting-row">
              <label>Сид мира</label>
              <input type="text" value={settings.seed} onChange={e => setSettings({...settings, seed: e.target.value})} placeholder="Случайный" />
            </div>
          </div>
        )}

        {tab === 'create' && (
          <div className="create-panel">
            <h2>Создание сервера</h2>
            <p>Minecraft 1.16.5 Vanilla</p>
            <div className="create-settings">
              <div className="setting-row">
                <label>Режим игры</label>
                <select value={settings.gamemode} onChange={e => setSettings({...settings, gamemode: e.target.value})}>
                  <option value="survival">Выживание</option>
                  <option value="creative">Творческий</option>
                  <option value="adventure">Приключение</option>
                </select>
              </div>
              <div className="setting-row">
                <label>Сложность</label>
                <select value={settings.difficulty} onChange={e => setSettings({...settings, difficulty: e.target.value})}>
                  <option value="peaceful">Мирная</option>
                  <option value="easy">Легкая</option>
                  <option value="normal">Нормальная</option>
                  <option value="hard">Сложная</option>
                </select>
              </div>
              <div className="setting-row">
                <label>Игроков</label>
                <input type="number" value={settings.maxPlayers} onChange={e => setSettings({...settings, maxPlayers: +e.target.value})} />
              </div>
              <div className="setting-row">
                <label>PVP</label>
                <input type="checkbox" checked={settings.pvp} onChange={e => setSettings({...settings, pvp: e.target.checked})} />
              </div>
              <div className="setting-row">
                <label>Сид</label>
                <input type="text" value={settings.seed} onChange={e => setSettings({...settings, seed: e.target.value})} placeholder="Случайный" />
              </div>
            </div>
            <button className="btn create-btn" onClick={createServer}>Создать сервер</button>
          </div>
        )}

        {editFile && (
          <div className="modal-overlay">
            <div className="modal">
              <div className="modal-header">
                <span>{editFile.path}</span>
                <button onClick={() => setEditFile(null)}>X</button>
              </div>
              <textarea 
                value={editFile.content} 
                onChange={e => setEditFile({...editFile, content: e.target.value})}
              />
              <div className="modal-footer">
                <button onClick={saveFile}>Сохранить</button>
                <button onClick={() => setEditFile(null)}>Отмена</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}
