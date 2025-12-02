require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Configuration
const PORT = process.env.PORT || 3000;
const OPERATOR_CODE = process.env.OPERATOR_CODE || 'ADMIN2024';
const INITIAL_PARTICIPANT_CODE = process.env.PARTICIPANT_CODE || 'mts3542';

// État de l'application
let appState = {
  siteOpen: false,
  participantCode: INITIAL_PARTICIPANT_CODE,
  currentQuestion: null,
  participants: new Map(),
  operator: null,
  questionHistory: [],
  totalQuestionsAsked: 0
};

// Génération code aléatoire
function generateCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// Calcul statistiques
function getStats() {
  return {
    totalParticipants: appState.participants.size,
    connectedParticipants: Array.from(appState.participants.values()).filter(p => p.connected).length,
    totalQuestions: appState.totalQuestionsAsked,
    siteStatus: appState.siteOpen ? 'OUVERT' : 'FERMÉ',
    currentCode: appState.participantCode
  };
}

// Calcul classement
function getLeaderboard() {
  return Array.from(appState.participants.values())
    .filter(p => p.connected)
    .sort((a, b) => b.score - a.score)
    .map((p, index) => ({
      rank: index + 1,
      name: p.name,
      score: p.score,
      answeredQuestions: p.answeredQuestions
    }));
}

// Diffusion classement à tous
function broadcastLeaderboard() {
  const leaderboard = getLeaderboard();
  io.emit('leaderboard_update', leaderboard);
}

// Diffusion statistiques à l'opérateur
function broadcastStats() {
  if (appState.operator) {
    io.to(appState.operator).emit('stats_update', getStats());
  }
}

// Routes API
app.post('/api/generate-code', (req, res) => {
  appState.participantCode = generateCode();
  res.json({ 
    success: true, 
    code: appState.participantCode 
  });
  broadcastStats();
});

app.post('/api/toggle-site', (req, res) => {
  appState.siteOpen = !appState.siteOpen;
  res.json({ 
    success: true, 
    isOpen: appState.siteOpen 
  });
  io.emit('site_status_changed', { isOpen: appState.siteOpen });
  broadcastStats();
});

app.get('/api/status', (req, res) => {
  res.json({ 
    isOpen: appState.siteOpen,
    code: appState.participantCode
  });
});

// Socket.IO
io.on('connection', (socket) => {
  console.log(`Nouvelle connexion: ${socket.id}`);

  // LOGIN
  socket.on('login', ({ name, code }) => {
    // Vérification opérateur
    if (code === OPERATOR_CODE) {
      appState.operator = socket.id;
      socket.emit('login_response', {
        success: true,
        role: 'operator',
        name: 'Opérateur'
      });
      broadcastStats();
      socket.emit('leaderboard_update', getLeaderboard());
      return;
    }

    // Vérification participant
    if (!appState.siteOpen) {
      socket.emit('login_response', {
        success: false,
        message: 'Le site est actuellement fermé. Veuillez réessayer plus tard.'
      });
      return;
    }

    if (code !== appState.participantCode) {
      socket.emit('login_response', {
        success: false,
        message: 'Code d\'accès invalide.'
      });
      return;
    }

    if (!name || name.trim().length === 0) {
      socket.emit('login_response', {
        success: false,
        message: 'Veuillez entrer un nom valide.'
      });
      return;
    }

    // Connexion participant réussie
    appState.participants.set(socket.id, {
      id: socket.id,
      name: name.trim(),
      score: 0,
      answeredQuestions: 0,
      connected: true
    });

    socket.emit('login_response', {
      success: true,
      role: 'participant',
      name: name.trim(),
      score: 0
    });

    // Envoyer question en cours si elle existe
    if (appState.currentQuestion) {
      socket.emit('question_received', appState.currentQuestion);
    }

    broadcastLeaderboard();
    broadcastStats();
  });

  // ENVOI QUESTION (opérateur)
  socket.on('send_question', (questionData) => {
    if (socket.id !== appState.operator) {
      socket.emit('error', { message: 'Non autorisé' });
      return;
    }

    appState.currentQuestion = {
      ...questionData,
      timestamp: Date.now(),
      answers: new Map()
    };

    appState.totalQuestionsAsked++;

    // Diffuser la question à tous les participants
    const questionToSend = {
      question: questionData.question,
      type: questionData.type,
      options: questionData.options
    };

    io.emit('question_received', questionToSend);
    broadcastStats();
  });

  // RÉPONSE PARTICIPANT
  socket.on('submit_answer', ({ answerIndex }) => {
    const participant = appState.participants.get(socket.id);
    
    if (!participant) {
      socket.emit('answer_response', {
        success: false,
        message: 'Participant non trouvé'
      });
      return;
    }

    if (!appState.currentQuestion) {
      socket.emit('answer_response', {
        success: false,
        message: 'Aucune question active'
      });
      return;
    }

    // Vérifier si déjà répondu
    if (appState.currentQuestion.answers.has(socket.id)) {
      socket.emit('answer_response', {
        success: false,
        message: 'Vous avez déjà répondu à cette question'
      });
      return;
    }

    const isCorrect = answerIndex === appState.currentQuestion.correctAnswer;
    
    // Enregistrer la réponse
    appState.currentQuestion.answers.set(socket.id, {
      answerIndex,
      isCorrect,
      timestamp: Date.now()
    });

    // Mise à jour score
    if (isCorrect) {
      participant.score += 10;
    }
    participant.answeredQuestions++;

    socket.emit('answer_response', {
      success: true,
      isCorrect,
      correctAnswer: appState.currentQuestion.correctAnswer,
      newScore: participant.score
    });

    broadcastLeaderboard();
    broadcastStats();
  });

  // DEMANDE CLASSEMENT
  socket.on('request_leaderboard', () => {
    socket.emit('leaderboard_update', getLeaderboard());
  });

  // DEMANDE STATISTIQUES
  socket.on('request_stats', () => {
    if (socket.id === appState.operator) {
      socket.emit('stats_update', getStats());
    }
  });

  // EFFACER QUESTION (opérateur)
  socket.on('clear_question', () => {
    if (socket.id === appState.operator) {
      appState.currentQuestion = null;
      io.emit('question_cleared');
      broadcastStats();
    }
  });

  // DÉCONNEXION
  socket.on('disconnect', () => {
    console.log(`Déconnexion: ${socket.id}`);

    if (socket.id === appState.operator) {
      appState.operator = null;
    }

    const participant = appState.participants.get(socket.id);
    if (participant) {
      participant.connected = false;
      broadcastLeaderboard();
      broadcastStats();
    }
  });
});

// Démarrage serveur
server.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════╗
║   🎯 QUIZ EN TEMPS RÉEL - SERVEUR ACTIF   ║
╚═══════════════════════════════════════════╝

🌐 Serveur: http://localhost:${PORT}
👤 Code Opérateur: ${OPERATOR_CODE}
🎮 Code Participant: ${appState.participantCode}
📊 Statut: ${appState.siteOpen ? 'OUVERT' : 'FERMÉ'}

✨ Prêt à accueillir les joueurs !
  `);
});