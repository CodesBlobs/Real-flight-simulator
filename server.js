const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST']
    }
});

// Serve static files (also works locally)
app.use(express.static(path.join(__dirname)));

// Room management
const rooms = {}; // code -> { host, players: { socketId -> { name } } }

function genRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    // ensure unique
    if (rooms[code]) return genRoomCode();
    return code;
}

io.on('connection', (socket) => {
    console.log('Player connected:', socket.id);
    let currentRoom = null;

    socket.on('createRoom', (data, callback) => {
        const code = genRoomCode();
        currentRoom = code;
        rooms[code] = { host: socket.id, players: {} };
        rooms[code].players[socket.id] = {
            name: data.name || 'HOST',
            planeType: data.planeType || 'fighter'
        };
        socket.join(code);
        callback({ code });
        console.log(`Room ${code} created by ${socket.id} (${data.planeType})`);
    });

    socket.on('joinRoom', (data, callback) => {
        const code = (data.code || '').toUpperCase().trim();
        if (!rooms[code]) {
            callback({ error: 'Room not found' });
            return;
        }
        currentRoom = code;
        rooms[code].players[socket.id] = {
            name: data.name || 'PILOT',
            planeType: data.planeType || 'fighter'
        };
        socket.join(code);

        // Tell everyone in the room about the new player
        socket.to(code).emit('playerJoined', {
            id: socket.id,
            name: data.name || 'PILOT',
            planeType: data.planeType || 'fighter'
        });

        // Tell the joiner about existing players
        const existingPlayers = {};
        for (const pid in rooms[code].players) {
            if (pid !== socket.id) {
                existingPlayers[pid] = rooms[code].players[pid];
            }
        }

        callback({ ok: true, players: existingPlayers, host: rooms[code].host });
    });

    socket.on('startGame', () => {
        if (currentRoom && rooms[currentRoom] && rooms[currentRoom].host === socket.id) {
            io.to(currentRoom).emit('gameStarted');
            console.log(`Game started in room ${currentRoom}`);
        }
    });

    // Relay game state (position, quaternion)
    socket.on('state', (data) => {
        if (!currentRoom) return;
        socket.to(currentRoom).volatile.emit('state', {
            id: socket.id,
            px: data.px, py: data.py, pz: data.pz,
            qx: data.qx, qy: data.qy, qz: data.qz, qw: data.qw,
            name: data.name
        });
    });

    // Relay weapon fire
    socket.on('fire', (data) => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('fire', {
            id: socket.id,
            weapon: data.weapon,
            px: data.px, py: data.py, pz: data.pz,
            dx: data.dx, dy: data.dy, dz: data.dz,
            targetIdx: data.targetIdx
        });
    });

    // Relay target hits
    socket.on('targetHit', (data) => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('targetHit', {
            id: socket.id,
            idx: data.idx
        });
    });

    // Relay hello/name updates
    socket.on('hello', (data) => {
        if (!currentRoom) return;
        if (rooms[currentRoom] && rooms[currentRoom].players[socket.id]) {
            rooms[currentRoom].players[socket.id].name = data.name;
        }
        socket.to(currentRoom).emit('hello', {
            id: socket.id,
            name: data.name
        });
    });

    // Relay chat messages
    socket.on('chat', (data) => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('chat', {
            name: data.name,
            text: data.text
        });
    });

    socket.on('disconnect', () => {
        console.log('Player disconnected:', socket.id);
        if (currentRoom && rooms[currentRoom]) {
            delete rooms[currentRoom].players[socket.id];
            socket.to(currentRoom).emit('playerLeft', { id: socket.id });

            // Clean up empty rooms
            if (Object.keys(rooms[currentRoom].players).length === 0) {
                delete rooms[currentRoom];
                console.log(`Room ${currentRoom} deleted (empty)`);
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Flight Simulator server running on http://localhost:${PORT}`);
});
