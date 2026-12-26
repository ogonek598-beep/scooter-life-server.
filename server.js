const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});
const PORT = process.env.PORT || 3000;
const rooms = new Map();
app.get('/', (_req, res) => res.type('text').send('Scooter Life multiplayer server is online.'));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
function publicRoom(r) {
  return { id:r.id, name:r.name, host:r.host, max:r.max, vehicle:r.vehicle, vehicleName:r.vehicleName,
    infinite:r.infinite, duo:r.duo, color:r.color, created:r.created,
    players:[...r.players.values()].map(({socketId, ...p})=>p) };
}
function listRooms() { return [...rooms.values()].map(publicRoom); }
function publishRooms() { io.emit('rooms:update', listRooms()); }
function publishRoom(r) { io.to(r.id).emit('room:update', publicRoom(r)); io.to(r.id).emit('room:state', [...r.players.values()].map(({socketId,...p})=>p)); publishRooms(); }
function leave(socket, roomId) {
  const r=rooms.get(roomId); if(!r)return;
  for(const [id,p] of r.players) if(p.socketId===socket.id) r.players.delete(id);
  socket.leave(roomId);
  if(!r.players.size) rooms.delete(roomId);
  else { if(!r.players.has(r.host)) r.host=r.players.keys().next().value; publishRoom(r); }
  publishRooms();
}
io.on('connection', socket => {
  socket.on('rooms:list', (_data, ack) => ack?.({ok:true,rooms:listRooms()}));
  socket.on('room:create', (d, ack) => {
    if(!d || !d.id) return ack?.({ok:false,error:'Не найден ID игрока'});
    const max=Math.max(1,Math.min(10,Number(d.max)||6));
    if([...rooms.values()].some(r=>r.players.has(d.id))) return ack?.({ok:false,error:'Этот игрок уже находится в комнате'});
    let id; do { id='SL-'+Math.random().toString(36).slice(2,7).toUpperCase(); } while(rooms.has(id));
    const r={id,name:String(d.name||'Scooter session').slice(0,32),host:d.id,max,vehicle:String(d.vehicle||'g2'),vehicleName:String(d.vehicleName||d.vehicle||'Scooter'),infinite:!!d.infinite,duo:!!d.duo,color:/^#[0-9a-f]{6}$/i.test(d.color)?d.color:'#8b5cf6',created:Date.now(),players:new Map()};
    r.players.set(d.id,{id:d.id,name:'Хост '+String(d.id).slice(-4),vehicle:r.vehicle,status:'lobby',x:0,angle:0,speed:0,color:r.color,lastSeen:Date.now(),socketId:socket.id});
    rooms.set(id,r);socket.join(id);publishRoom(r);ack?.({ok:true,room:publicRoom(r)});
  });
  socket.on('room:join',(d,ack)=>{
    const r=rooms.get(d?.roomId);if(!r)return ack?.({ok:false,error:'Комната уже закрыта'});
    if(r.players.size>=r.max)return ack?.({ok:false,error:'В комнате нет свободных мест'});
    if([...rooms.values()].some(x=>x.players.has(d.id)))return ack?.({ok:false,error:'Сначала выйди из предыдущей комнаты'});
    r.players.set(d.id,{id:d.id,name:String(d.name||'Игрок').slice(0,24),vehicle:r.vehicle,status:'lobby',x:0,angle:0,speed:0,color:r.color,lastSeen:Date.now(),socketId:socket.id});
    socket.join(r.id);publishRoom(r);ack?.({ok:true,room:publicRoom(r)});
  });
  socket.on('room:leave', (d,ack)=>{leave(socket,d?.roomId);ack?.({ok:true})});
  socket.on('player:state', d=>{const r=rooms.get(d?.roomId),p=r?.players.get(d?.id);if(!p||p.socketId!==socket.id)return;
    p.x=Number.isFinite(+d.x)?Math.max(-1e7,Math.min(1e7,+d.x)):p.x;p.angle=Number.isFinite(+d.angle)?+d.angle:p.angle;p.speed=Number.isFinite(+d.speed)?+d.speed:p.speed;p.status=d.status==='racing'?'racing':'lobby';p.lastSeen=Date.now();if(/^#[0-9a-f]{6}$/i.test(d.color||''))p.color=d.color;
    socket.to(r.id).emit('room:state',[...r.players.values()].map(({socketId,...v})=>v));
  });
  socket.on('player:status',d=>{const r=rooms.get(d?.roomId);if(!r)return;for(const p of r.players.values())if(p.socketId===socket.id){p.status=d.status==='racing'?'racing':'lobby';p.lastSeen=Date.now()}publishRoom(r)});
  socket.on('room:custom',d=>{const r=rooms.get(d?.roomId);if(!r)return;if(/^#[0-9a-f]{6}$/i.test(d.color||''))r.color=d.color;publishRoom(r)});
  socket.on('room:camera',d=>{const r=rooms.get(d?.roomId);if(!r)return;io.to(r.id).emit('room:camera:update',{target:d.target,follow:!!d.follow})});
  socket.on('disconnect',()=>{for(const id of [...rooms.keys()])leave(socket,id)});
});
setInterval(()=>{const now=Date.now();for(const [id,r] of rooms){for(const [pid,p] of r.players)if(now-p.lastSeen>30000)r.players.delete(pid);if(!r.players.size)rooms.delete(id);else if(!r.players.has(r.host)){r.host=r.players.keys().next().value;publishRoom(r)}}publishRooms()},5000);
server.listen(PORT,()=>console.log(`Scooter Life server listening on ${PORT}`));
