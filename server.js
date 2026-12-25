'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const RANK_FILE = path.join(DATA_DIR, 'leaderboard.json');
const CLUB_FILE = path.join(DATA_DIR, 'clubs.json');
const VALID_MODES = new Set(['1v1', '2v2', 'ffa']);
const CHAR_COUNT = 12;
const ARENA_MAPS = ['sumoball-arena', 'bridge-island', 'magma-mine', 'obsidian-forge', 'cloud-kingdom', 'solar-void', 'ruined-station'];
function randomArena() { return ARENA_MAPS[Math.floor(Math.random() * ARENA_MAPS.length)]; }
const rooms = new Map();
const clients = new Map();
const queues = new Map([['1v1', []], ['2v2', []], ['ffa', []]]);
let leaderboard = [];
let clubs = [];

function safeName(value) {
  const name = String(value || 'SUMO PLAYER').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 18);
  return name || 'SUMO PLAYER';
}
function send(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function broadcast(room, payload, except = null) {
  for (const player of room.players) if (player.ws !== except) send(player.ws, payload);
}
function publicRoom(room) {
  return {
    code: room.code,
    mode: room.mode,
    hostId: room.hostId,
    phase: room.phase,
    teamMode: room.mode === '2v2',
    ranked: !!room.ranked,
    map: room.map || 'sumoball-arena',
    players: room.players.map(p => ({ id: p.id, name: p.name, ready: !!p.ready, team: p.team, charId: p.charId, skillChoice: p.skillChoice || 0, locked: !!p.locked, rematchReady: !!p.rematchReady }))
  };
}
function updateRoom(room) {
  broadcast(room, { type: 'room', room: publicRoom(room) });
}
function createCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), b => chars[b % chars.length]).join('');
  } while (rooms.has(code));
  return code;
}
function modeCapacity(mode) { return mode === '1v1' ? 2 : 4; }
function chooseTeam(room) {
  if (room.mode === '1v1') return room.players.length ? 1 : 0;
  if (room.mode === 'ffa') {
    const used = new Set(room.players.map(p => p.team));
    for (let i = 0; i < 4; i++) if (!used.has(i)) return i;
    return 0;
  }
  const counts = [0, 1].map(t => room.players.filter(p => p.team === t).length);
  return counts[0] <= counts[1] ? 0 : 1;
}
function roomFor(ws) {
  const id = clients.get(ws);
  if (!id) return null;
  for (const room of rooms.values()) {
    const player = room.players.find(p => p.id === id);
    if (player) return { room, player };
  }
  return null;
}
function enoughPlayers(room) {
  if (room.mode === '1v1') return room.players.length === 2;
  if (room.ranked) return (room.mode === '2v2' || room.mode === 'ffa') && room.players.length === 4;
  if (room.mode === '2v2') return room.players.length >= 2;
  return room.mode === 'ffa' && room.players.length === 4;
}
function persistRanks() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(RANK_FILE, JSON.stringify(leaderboard.slice(0, 250), null, 2));
  } catch (err) {
    console.error('Leaderboard save failed:', err.message);
  }
}
function loadRanks() {
  try {
    const data = JSON.parse(fs.readFileSync(RANK_FILE, 'utf8'));
    if (Array.isArray(data)) leaderboard = data.filter(x => x && typeof x.name === 'string').slice(0, 250);
  } catch (_) { leaderboard = []; }
}
function sortedTop50() {
  return [...leaderboard].sort((a, b) => (b.crowns - a.crowns) || (b.xp - a.xp) || a.name.localeCompare(b.name)).slice(0, 50).map((row, index) => ({ ...row, rank: index + 1 }));
}
function addRank(msg) {
  const name = safeName(msg.name);
  const key = name.toLocaleLowerCase('en-US');
  const row = {
    name,
    crowns: Math.max(0, Math.min(1000000, Math.floor(Number(msg.crowns) || 0))),
    xp: Math.max(0, Math.min(100000000, Math.floor(Number(msg.xp) || 0)))
  };
  const index = leaderboard.findIndex(x => String(x.name).toLocaleLowerCase('en-US') === key);
  if (index >= 0) leaderboard[index] = row;
  else leaderboard.push(row);
  leaderboard = leaderboard.sort((a, b) => (b.crowns - a.crowns) || (b.xp - a.xp)).slice(0, 250);
  persistRanks();
}
function cancelSelection(room) {
  if (room.selectionTimer) clearTimeout(room.selectionTimer);
  room.selectionTimer = null;
  room.phase = 'lobby';
  for (const p of room.players) { p.ready = false; p.locked = false; p.charId = 1; p.skillChoice = 0; }
  broadcast(room, { type: 'selectionCancelled' });
  updateRoom(room);
}
function lockAllAndStart(room) {
  if (room.phase !== 'selection') return;
  if (room.selectionTimer) clearTimeout(room.selectionTimer);
  room.selectionTimer = null;
  const entries = room.players.map(p => ({ id: p.id, name: p.name, team: p.team, charId: p.charId, skillChoice: p.skillChoice || 0, bot: false }));
  if (room.mode === '2v2' && !room.ranked) {
    while (entries.length < 4) {
      const teamCounts = [0, 1].map(t => entries.filter(p => p.team === t).length);
      const team = teamCounts[0] <= teamCounts[1] ? 0 : 1;
      entries.push({ id: null, name: `CPU ${entries.length + 1}`, team, charId: [0, 2, 3, 4, 5, 6][entries.length % 6], bot: true });
    }
  }
  const config = {
    hostId: room.hostId,
    teamMode: room.mode === '2v2',
    mode: room.mode,
    map: room.map || 'sumoball-arena',
    ranked: !!room.ranked,
    players: entries
  };
  room.phase = 'playing';
  room.lastActivity = Date.now();
  broadcast(room, { type: 'matchStart', config });
}
function beginSelection(room) {
  if (room.phase !== 'lobby' || !enoughPlayers(room)) return;
  if (!room.players.every(p => p.ready)) return;
  room.phase = 'selection';
  room.selectionStarted = Date.now();
  room.players.forEach(p => { p.locked = false; p.charId = 1; p.skillChoice = 0; });
  broadcast(room, { type: 'selection', remainingMs: 15000 });
  room.selectionTimer = setTimeout(() => {
    for (const player of room.players) player.locked = true;
    lockAllAndStart(room);
  }, 15000);
  updateRoom(room);
}
function removeFromQueues(ws) {
  for (const list of queues.values()) {
    const index = list.findIndex(entry => entry.ws === ws);
    if (index >= 0) list.splice(index, 1);
  }
}
function startRankedRoom(mode, group) {
  const room = { code: createCode(), mode, hostId: clients.get(group[0].ws), phase: 'lobby', players: [], ranked: true, map: randomArena(), selectionTimer: null, lastActivity: Date.now() };
  for (const entry of group) {
    const id = clients.get(entry.ws);
    room.players.push({ id, ws: entry.ws, name: safeName(entry.name), team: chooseTeam(room), ready: true, locked: false, charId: 1, skillChoice: 0, rematchReady: false });
  }
  rooms.set(room.code, room);
  updateRoom(room);
  beginSelection(room);
}
function enqueueRanked(ws, msg) {
  const mode = VALID_MODES.has(msg.mode) ? msg.mode : '1v1';
  removeFromQueues(ws);
  const list = queues.get(mode);
  list.push({ ws, name: safeName(msg.name), joinedAt: Date.now() });
  send(ws, { type: 'queueSearching', mode, position: list.length });
  const capacity = mode === '1v1' ? 2 : 4;
  if (list.length >= capacity) {
    const group = list.splice(0, capacity);
    startRankedRoom(mode, group);
  }
}
function removePlayer(ws) {
  removeFromQueues(ws);
  const found = roomFor(ws);
  clients.delete(ws);
  if (!found) return;
  const { room, player } = found;
  const wasSelecting = room.phase === 'selection';
  room.players = room.players.filter(p => p !== player);
  room.lastActivity = Date.now();
  if (!room.players.length) {
    if (room.selectionTimer) clearTimeout(room.selectionTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.phase === 'playing' && room.hostId === player.id) {
    broadcast(room, { type: 'roomClosed' });
    if (room.selectionTimer) clearTimeout(room.selectionTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === player.id) room.hostId = room.players[0].id;
  broadcast(room, { type: 'peerLeft', name: player.name });
  if (wasSelecting) cancelSelection(room);
  else if (room.phase === 'lobby' || room.phase === 'finished') updateRoom(room);
  else if (room.phase === 'playing' && room.mode === 'ffa' && room.players.length === 1) {
    broadcast(room, { type: 'matchEnd', winnerTeam: -1, winnerId: room.players[0].id });
    room.phase = 'finished';
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type' });
  res.end(JSON.stringify(payload));
}
function persistClubs() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(CLUB_FILE, JSON.stringify(clubs, null, 2)); }
  catch (err) { console.error('Club save failed:', err.message); }
}
function loadClubs() {
  try {
    const data = JSON.parse(fs.readFileSync(CLUB_FILE, 'utf8'));
    if (Array.isArray(data)) clubs = data.filter(c => c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.members)).slice(0, 10000);
  } catch (_) { clubs = []; }
}
function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > limit) { reject(new Error('Request too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch (_) { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type' }); res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  if ((url.pathname === '/health' || url.pathname === '/') && req.method === 'GET') {
    sendJson(res, 200, { ok: true, service: 'sumoball-online-server', version: '6.0.0', rooms: rooms.size, players: clients.size, queues: Object.fromEntries([...queues].map(([k,v]) => [k,v.length])), clubs: clubs.length });
    return;
  }
  function publicClub(club) {
    return { id: club.id, name: club.name, capacity: club.capacity, leader: club.leader,
      members: Array.isArray(club.members) ? club.members : [], createdAt: club.createdAt || 0,
      locked: !!club.passwordHash };
  }
  function passwordMatches(club, supplied) {
    if (!club.passwordHash) return true;
    const password = String(supplied || '');
    if (!password || password.length > 32 || !club.passwordSalt) return false;
    const candidate = crypto.scryptSync(password, Buffer.from(club.passwordSalt, 'hex'), 64);
    const expected = Buffer.from(club.passwordHash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
  }
  if (url.pathname === '/api/clubs' && req.method === 'GET') { sendJson(res, 200, { clubs: clubs.map(publicClub) }); return; }
  if (url.pathname === '/api/clubs' && req.method === 'POST') {
    try {
      const data = await readBody(req);
      const name = String(data.name || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 22);
      const capacity = Number(data.capacity);
      const leader = safeName(data.leader);
      const password = String(data.password || '');
      if (name.length < 3) { sendJson(res, 400, { error: 'Club name must be 3–22 characters.' }); return; }
      if (![25, 50, 100].includes(capacity)) { sendJson(res, 400, { error: 'Club capacity must be 25, 50 or 100.' }); return; }
      if (password && (password.length < 4 || password.length > 32)) { sendJson(res, 400, { error: 'Club password must be 4–32 characters.' }); return; }
      if (clubs.some(c => c.name.toLocaleLowerCase('en-US') === name.toLocaleLowerCase('en-US'))) { sendJson(res, 409, { error: 'That club name is already taken.' }); return; }
      if (clubs.length >= 10000) { sendJson(res, 507, { error: 'Club limit reached.' }); return; }
      const club = { id: 'club-' + crypto.randomBytes(6).toString('hex'), name, capacity, leader, members: [leader], createdAt: Date.now() };
      if (password) {
        const salt = crypto.randomBytes(16);
        club.passwordSalt = salt.toString('hex');
        club.passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
      }
      clubs.push(club); persistClubs(); sendJson(res, 201, { club: publicClub(club) });
    } catch (err) { sendJson(res, 400, { error: err.message || 'Invalid request.' }); }
    return;
  }
  const clubDeleteMatch = url.pathname.match(/^\/api\/clubs\/([a-zA-Z0-9-]+)$/);
  if (clubDeleteMatch && req.method === 'DELETE') {
    try {
      const data = await readBody(req);
      const index = clubs.findIndex(c => c.id === clubDeleteMatch[1]);
      if (index < 0) { sendJson(res, 404, { error: 'Club not found.' }); return; }
      const club = clubs[index];
      if (safeName(data.leader) !== club.leader) { sendJson(res, 403, { error: 'Only the club leader can delete this club.' }); return; }
      clubs.splice(index, 1); persistClubs(); sendJson(res, 200, { deleted: true, id: club.id });
    } catch (err) { sendJson(res, 400, { error: err.message || 'Invalid request.' }); }
    return;
  }
  const joinMatch = url.pathname.match(/^\/api\/clubs\/([a-zA-Z0-9-]+)\/join$/);
  if (joinMatch && req.method === 'POST') {
    try {
      const data = await readBody(req);
      const player = safeName(data.player);
      const club = clubs.find(c => c.id === joinMatch[1]);
      if (!club) { sendJson(res, 404, { error: 'Club not found.' }); return; }
      if (!passwordMatches(club, data.password)) { sendJson(res, 401, { error: 'Incorrect club password.' }); return; }
      if (club.members.includes(player)) { sendJson(res, 200, { club: publicClub(club), joined: false }); return; }
      if (club.members.length >= club.capacity) { sendJson(res, 409, { error: 'Club is full.' }); return; }
      club.members.push(player); persistClubs(); sendJson(res, 200, { club: publicClub(club), joined: true });
    } catch (err) { sendJson(res, 400, { error: err.message || 'Invalid request.' }); }
    return;
  }
  sendJson(res, 404, { error: 'Not found' });
});
const wss = new WebSocket.Server({ server, maxPayload: 32 * 1024 });

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const playerId = crypto.randomUUID();
  clients.set(ws, playerId);
  send(ws, { type: 'welcome', playerId });
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_) { send(ws, { type: 'error', message: 'Invalid message format.' }); return; }
    if (!msg || typeof msg.type !== 'string') return;
    const found = roomFor(ws);

    if (msg.type === 'create') {
      if (found) { send(ws, { type: 'error', message: 'You are already in a room.' }); return; }
      const mode = VALID_MODES.has(msg.mode) ? msg.mode : '1v1';
      const room = {
        code: createCode(), mode, hostId: playerId, phase: 'lobby', players: [], ranked: false, map: ARENA_MAPS.includes(msg.map) ? msg.map : randomArena(),
        selectionTimer: null, lastActivity: Date.now()
      };
      room.players.push({ id: playerId, ws, name: safeName(msg.name), team: 0, ready: false, locked: false, charId: 1, skillChoice: 0, rematchReady: false });
      rooms.set(room.code, room);
      clients.set(ws, playerId);
      send(ws, { type: 'room', room: publicRoom(room) });
      return;
    }

    if (msg.type === 'join') {
      if (found) { send(ws, { type: 'error', message: 'Leave your current room first.' }); return; }
      const code = String(msg.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room || room.phase !== 'lobby') { send(ws, { type: 'error', message: 'Room not found or no longer accepting players.' }); return; }
      if (msg.mode && msg.mode !== room.mode) { send(ws, { type: 'error', message: 'This room uses a different game mode.' }); return; }
      if (room.players.length >= modeCapacity(room.mode)) { send(ws, { type: 'error', message: 'This room is full.' }); return; }
      room.players.push({ id: playerId, ws, name: safeName(msg.name), team: chooseTeam(room), ready: false, locked: false, charId: 1, skillChoice: 0, rematchReady: false });
      room.lastActivity = Date.now();
      updateRoom(room);
      return;
    }

    if (msg.type === 'leaderboard') { send(ws, { type: 'leaderboard', rows: sortedTop50() }); return; }
    if (msg.type === 'rankUpdate') { addRank(msg); send(ws, { type: 'rankAck' }); return; }
    if (msg.type === 'matchmake') { if (found) { send(ws, { type: 'error', message: 'Leave your current room first.' }); return; } enqueueRanked(ws, msg); return; }
    if (msg.type === 'queueLeave') { removeFromQueues(ws); send(ws, { type: 'queueLeft' }); return; }
    if (!found) { if (msg.type !== 'leave') send(ws, { type: 'error', message: 'Join or create a room first.' }); return; }

    const { room, player } = found;
    room.lastActivity = Date.now();
    if (msg.type === 'leave') { removePlayer(ws); return; }

    if (msg.type === 'rematch' && room.phase === 'finished') {
      player.rematchReady = true;
      const readyCount = room.players.filter(p => p.rematchReady).length;
      broadcast(room, { type: 'rematchStatus', readyCount, total: room.players.length });
      if (readyCount === room.players.length) {
        room.phase = 'lobby'; room.lastActivity = Date.now();
        for (const p of room.players) { p.ready = false; p.locked = false; p.rematchReady = false; p.charId = 1; p.skillChoice = 0; }
        updateRoom(room);
      }
      return;
    }
    if (msg.type === 'ready' && room.phase === 'lobby') {
      player.ready = !!msg.ready;
      updateRoom(room);
      beginSelection(room);
      return;
    }
    if (msg.type === 'team' && room.phase === 'lobby' && room.mode === '2v2') {
      const team = Number(msg.team) === 1 ? 1 : 0;
      const occupants = room.players.filter(p => p.team === team && p !== player).length;
      if (occupants < 2) player.team = team;
      updateRoom(room);
      return;
    }
    if (msg.type === 'pick' && room.phase === 'selection' && !player.locked) {
      const id = Math.floor(Number(msg.charId));
      if (Number.isInteger(id) && id >= 0 && id < CHAR_COUNT) player.charId = id;
      player.skillChoice = Number(msg.skillChoice) === 1 ? 1 : 0;
      updateRoom(room);
      return;
    }
    if (msg.type === 'lock' && room.phase === 'selection') {
      player.locked = true;
      if (room.players.every(p => p.locked)) lockAllAndStart(room);
      return;
    }
    if (room.phase === 'playing') {
      if (msg.type === 'input') {
        const host = room.players.find(p => p.id === room.hostId);
        if (player.id !== room.hostId && host) send(host.ws, { type: 'peerInput', playerId: player.id, input: {
          up: !!msg.input?.up, down: !!msg.input?.down, left: !!msg.input?.left, right: !!msg.input?.right,
          angle: Math.max(-Math.PI * 8, Math.min(Math.PI * 8, Number(msg.input?.angle) || 0)), skill: !!msg.input?.skill
        }});
        return;
      }
      if (msg.type === 'state' && player.id === room.hostId) { broadcast(room, { type: 'state', state: msg.state }, ws); return; }
      if (['privateSkill', 'privateHit', 'privateFall'].includes(msg.type) && player.id === room.hostId) {
        const safe = { type: msg.type };
        if (msg.type === 'privateSkill') { safe.playerId = String(msg.playerId || ''); safe.charId = Math.max(0, Math.min(11, Math.floor(Number(msg.charId) || 0))); safe.skillChoice = Number(msg.skillChoice) === 1 ? 1 : 0; const effect = ['hanger','clothes','rope'].includes(msg.skillEffect) ? msg.skillEffect : null; if (effect) safe.skillEffect = effect; }
        if (msg.type === 'privateHit' || msg.type === 'privateFall') safe.playerId = String(msg.playerId || '');
        broadcast(room, safe, ws);
        return;
      }
      if (msg.type === 'matchEnd' && player.id === room.hostId) {
        room.phase = 'finished';
        broadcast(room, { type: 'matchEnd', winnerTeam: Number.isFinite(Number(msg.winnerTeam)) ? Number(msg.winnerTeam) : -1, winnerId: msg.winnerId ? String(msg.winnerId) : null });
        return;
      }
    }
  });
  ws.on('close', () => removePlayer(ws));
  ws.on('error', () => removePlayer(ws));
});

setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [code, room] of rooms) {
    if (room.lastActivity < cutoff && room.phase !== 'playing') {
      if (room.selectionTimer) clearTimeout(room.selectionTimer);
      rooms.delete(code);
      broadcast(room, { type: 'roomClosed' });
    }
  }
}, 60 * 1000).unref();

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (_) { ws.terminate(); }
  }
}, 30000).unref();

function shutdown() {
  clearInterval(heartbeat);
  for (const room of rooms.values()) {
    if (room.selectionTimer) clearTimeout(room.selectionTimer);
    broadcast(room, { type: 'roomClosed' });
  }
  for (const ws of wss.clients) { try { ws.close(1001, 'Server shutting down'); } catch (_) {} }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

loadRanks();
loadClubs();
server.listen(PORT, HOST, () => console.log(`SumoBall server v6 listening on ${HOST}:${PORT}`));
