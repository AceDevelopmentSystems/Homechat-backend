require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const mongoose = require('mongoose');

const authRoutes = require('./routes/auth');
const jwt = require('jsonwebtoken');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());

// MongoDB connection
mongoose.connect('mongodb://localhost:27017/socialworld', {
  useNewUrlParser: true,
  useUnifiedTopology: true,
});
mongoose.connection.on('connected', () => {
  console.log('MongoDB connected');
});
mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
});

// Auth routes
app.use('/api/auth', authRoutes);


// Simple admin password (demo only)
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const ADMIN_JWT_SECRET = process.env.ADMIN_JWT_SECRET || 'adminjwtsecret';

function checkAdminAuth(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  const token = auth.replace('Bearer ', '');
  try {
    const decoded = jwt.verify(token, ADMIN_JWT_SECRET);
    if (decoded && decoded.role === 'admin') return next();
    return res.status(401).json({ error: 'Unauthorized' });
  } catch {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// Admin login endpoint (returns JWT)
app.post('/admin/login', express.json(), (req, res) => {
  const { password } = req.body;
  if (password === ADMIN_PASSWORD) {
    const token = jwt.sign({ role: 'admin' }, ADMIN_JWT_SECRET, { expiresIn: '1d' });
    return res.json({ token });
  }
  res.status(401).json({ error: 'Invalid password' });
});

// Admin endpoint to fetch all user reports
app.get('/admin/reports', checkAdminAuth, (req, res) => {
  res.json(userReports);
});

app.get('/', (req, res) => {
  res.send('Backend running');
});

// Proximity tracking
const userPositions = {};
const userNames = {};
const userReports = [];
const bannedUserIds = new Set();
// Admin: ban user by ID
app.post('/admin/ban', express.json(), checkAdminAuth, (req, res) => {
  const { id } = req.body;
  if (id) {
    bannedUserIds.add(id);
    res.json({ success: true });
  } else {
    res.status(400).json({ success: false, error: 'No id provided' });
  }
});

// Admin: clear all reports
app.post('/admin/clear-reports', checkAdminAuth, (req, res) => {
  userReports.length = 0;
  res.json({ success: true });
});
  // Handle user reports
  socket.on('report-user', ({ reportedId, reportedUsername, reason }) => {
    userReports.push({
      reporterId: socket.id,
      reporterUsername: userNames[socket.id] || 'User',
      reportedId,
      reportedUsername,
      reason,
      time: new Date().toISOString()
    });
    console.log(`User report: ${userNames[socket.id] || 'User'} reported ${reportedUsername} (${reportedId}): ${reason}`);
  });

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  // Block banned users from chat/voice
  if (bannedUserIds.has(socket.id)) {
    socket.disconnect(true);
    return;
  }

  socket.on('chat-message', (msg) => {
    // In a real app, filter by proximity and sanitize input
    if (!bannedUserIds.has(socket.id)) {
      io.emit('chat-message', msg);
    }
  });

  // --- Voice chat signaling ---
  socket.on('join-voice', ({ username }) => {
    if (bannedUserIds.has(socket.id)) {
      socket.disconnect(true);
      return;
    }
    userNames[socket.id] = username;
    socket.broadcast.emit('voice-join', { id: socket.id, username });
  });
  socket.on('voice-offer', ({ to, offer }) => {
    io.to(to).emit('voice-offer', { from: socket.id, offer });
  });
  socket.on('voice-answer', ({ to, answer }) => {
    io.to(to).emit('voice-answer', { from: socket.id, answer });
  });
  socket.on('voice-candidate', ({ to, candidate }) => {
    io.to(to).emit('voice-candidate', { from: socket.id, candidate });
  });

  // Track avatar position
  socket.on('avatar-position', (pos) => {
    userPositions[socket.id] = pos;
    // Find nearby users (within 3 units)
    const myPos = pos;
    const nearby = Object.entries(userPositions)
      .filter(([id, p]) => id !== socket.id && p && Math.sqrt((p.x - myPos.x) ** 2 + (p.z - myPos.z) ** 2) <= 3)
      .map(([id, p]) => ({ id, username: userNames[id] || 'User' }));
    socket.emit('nearby-users', nearby);
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    delete userPositions[socket.id];
    delete userNames[socket.id];
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
