// Connexion Socket.IO
const socket = io();

// État de l'application
let appState = {
  role: null,
  name: null,
  score: 0,
  currentQuestion: null,
  hasAnswered: false
};

// ====================================
// UTILITAIRES
// ====================================

function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(screenId).classList.add('active');
}

function showMessage(message, type = 'error') {
  const msgEl = document.getElementById('login-message');
  msgEl.textContent = message;
  msgEl.className = `message ${type}`;
}

function clearMessage() {
  const msgEl = document.getElementById('login-message');
  msgEl.className = 'message';
  msgEl.textContent = '';
}

// ====================================
// LOGIN
// ====================================

document.getElementById('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  clearMessage();

  const name = document.getElementById('name').value.trim();
  const code = document.getElementById('code').value.trim();

  if (!name || !code) {
    showMessage('Veuillez remplir tous les champs', 'error');
    return;
  }

  socket.emit('login', { name, code });
});

socket.on('login_response', (data) => {
  if (!data.success) {
    showMessage(data.message, 'error');
    return;
  }

  appState.role = data.role;
  appState.name = data.name;
  appState.score = data.score || 0;

  if (data.role === 'operator') {
    initOperator();
    showScreen('operator-screen');
  } else {
    initParticipant();
    showScreen('participant-screen');
  }
});

// ====================================
// OPÉRATEUR
// ====================================

function initOperator() {
  socket.emit('request_stats');
  socket.emit('request_leaderboard');

  // Toggle site
  document.getElementById('toggle-site').addEventListener('click', () => {
    fetch('/api/toggle-site', { method: 'POST' })
      .then(res => res.json())
      .then(data => {
        updateSiteStatus(data.isOpen);
      });
  });

  // Générer code
  document.getElementById('generate-code').addEventListener('click', () => {
    fetch('/api/generate-code', { method: 'POST' })
      .then(res => res.json())
      .then(data => {
        document.getElementById('current-code').textContent = data.code;
      });
  });

  // Type de question
  document.getElementById('question-type').addEventListener('change', (e) => {
    const optionsContainer = document.getElementById('options-container');
    if (e.target.value === 'truefalse') {
      optionsContainer.innerHTML = `
        <label>Options de réponse</label>
        <div class="option-group">
          <input type="text" class="option-input" value="Vrai" readonly>
          <input type="radio" name="correct" value="0" required>
        </div>
        <div class="option-group">
          <input type="text" class="option-input" value="Faux" readonly>
          <input type="radio" name="correct" value="1">
        </div>
      `;
    } else {
      optionsContainer.innerHTML = `
        <label>Options de réponse</label>
        <div class="option-group">
          <input type="text" class="option-input" placeholder="Option 1" required>
          <input type="radio" name="correct" value="0" required>
        </div>
        <div class="option-group">
          <input type="text" class="option-input" placeholder="Option 2" required>
          <input type="radio" name="correct" value="1">
        </div>
        <div class="option-group">
          <input type="text" class="option-input" placeholder="Option 3" required>
          <input type="radio" name="correct" value="2">
        </div>
        <div class="option-group">
          <input type="text" class="option-input" placeholder="Option 4" required>
          <input type="radio" name="correct" value="3">
        </div>
      `;
    }
  });

  // Envoyer question
  document.getElementById('question-form').addEventListener('submit', (e) => {
    e.preventDefault();

    const questionText = document.getElementById('question-text').value.trim();
    const questionType = document.getElementById('question-type').value;
    const correctAnswer = parseInt(document.querySelector('input[name="correct"]:checked').value);
    
    const options = Array.from(document.querySelectorAll('.option-input'))
      .map(input => input.value.trim())
      .filter(opt => opt.length > 0);

    if (!questionText || options.length < 2) {
      alert('Veuillez remplir tous les champs correctement');
      return;
    }

    socket.emit('send_question', {
      question: questionText,
      type: questionType,
      options,
      correctAnswer
    });

    // Reset form
    e.target.reset();
    alert('Question envoyée avec succès !');
  });

  // Effacer question
  document.getElementById('clear-question').addEventListener('click', () => {
    if (confirm('Voulez-vous effacer la question actuelle ?')) {
      socket.emit('clear_question');
    }
  });

  // Déconnexion
  document.getElementById('logout-operator').addEventListener('click', () => {
    if (confirm('Voulez-vous vraiment vous déconnecter ?')) {
      location.reload();
    }
  });
}

function updateSiteStatus(isOpen) {
  const statusText = document.getElementById('site-status-text');
  const toggleBtn = document.getElementById('toggle-site');

  if (isOpen) {
    statusText.textContent = 'OUVERT';
    statusText.className = 'status-badge open';
    toggleBtn.textContent = 'Fermer le site';
  } else {
    statusText.textContent = 'FERMÉ';
    statusText.className = 'status-badge closed';
    toggleBtn.textContent = 'Ouvrir le site';
  }
}

socket.on('stats_update', (stats) => {
  document.getElementById('stat-participants').textContent = stats.totalParticipants;
  document.getElementById('stat-questions').textContent = stats.totalQuestions;
  document.getElementById('stat-connected').textContent = stats.connectedParticipants;
  document.getElementById('current-code').textContent = stats.currentCode;
  updateSiteStatus(stats.siteStatus === 'OUVERT');
});

socket.on('leaderboard_update', (leaderboard) => {
  if (appState.role === 'operator') {
    updateOperatorLeaderboard(leaderboard);
  } else if (appState.role === 'participant') {
    updateParticipantLeaderboard(leaderboard);
  }
});

function updateOperatorLeaderboard(leaderboard) {
  const container = document.getElementById('operator-leaderboard');
  
  if (leaderboard.length === 0) {
    container.innerHTML = '<p class="empty-state">Aucun participant pour le moment</p>';
    return;
  }

  container.innerHTML = leaderboard.map((player, index) => {
    let rankClass = '';
    if (index === 0) rankClass = 'gold';
    else if (index === 1) rankClass = 'silver';
    else if (index === 2) rankClass = 'bronze';

    return `
      <div class="leaderboard-item">
        <div class="rank ${rankClass}">#${player.rank}</div>
        <div class="player-details">
          <div class="player-name">${player.name}</div>
          <div class="player-meta">${player.answeredQuestions} question(s) répondue(s)</div>
        </div>
        <div class="player-score">${player.score}</div>
      </div>
    `;
  }).join('');
}

// ====================================
// PARTICIPANT
// ====================================

function initParticipant() {
  document.getElementById('player-name').textContent = appState.name;
  document.getElementById('player-score').textContent = appState.score;

  socket.emit('request_leaderboard');

  // Déconnexion
  document.getElementById('logout-participant').addEventListener('click', () => {
    if (confirm('Voulez-vous vraiment vous déconnecter ?')) {
      location.reload();
    }
  });
}

socket.on('question_received', (question) => {
  appState.currentQuestion = question;
  appState.hasAnswered = false;

  document.getElementById('waiting-message').style.display = 'none';
  document.getElementById('question-display').style.display = 'block';
  document.getElementById('answer-feedback').style.display = 'none';

  document.getElementById('question-title').textContent = question.question;

  const answersContainer = document.getElementById('answers-container');
  answersContainer.innerHTML = question.options.map((option, index) => `
    <button class="answer-btn" data-index="${index}">
      ${option}
    </button>
  `).join('');

  // Event listeners pour les réponses
  document.querySelectorAll('.answer-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (appState.hasAnswered) return;
      
      const answerIndex = parseInt(btn.dataset.index);
      socket.emit('submit_answer', { answerIndex });
      
      // Désactiver tous les boutons
      document.querySelectorAll('.answer-btn').forEach(b => b.disabled = true);
    });
  });
});

socket.on('answer_response', (data) => {
  if (!data.success) {
    alert(data.message);
    return;
  }

  appState.hasAnswered = true;
  appState.score = data.newScore;

  document.getElementById('player-score').textContent = data.newScore;

  // Marquer les réponses
  const buttons = document.querySelectorAll('.answer-btn');
  buttons.forEach((btn, index) => {
    if (index === data.correctAnswer) {
      btn.classList.add('correct');
    } else if (parseInt(btn.dataset.index) === data.correctAnswer) {
      btn.classList.add('correct');
    }
  });

  // Afficher feedback
  const feedbackEl = document.getElementById('answer-feedback');
  feedbackEl.style.display = 'block';
  
  if (data.isCorrect) {
    feedbackEl.className = 'answer-feedback correct';
    feedbackEl.innerHTML = '✅ Bonne réponse ! +10 points';
  } else {
    feedbackEl.className = 'answer-feedback incorrect';
    feedbackEl.innerHTML = '❌ Mauvaise réponse. La bonne réponse était : ' + 
      appState.currentQuestion.options[data.correctAnswer];
  }
});

socket.on('question_cleared', () => {
  document.getElementById('waiting-message').style.display = 'block';
  document.getElementById('question-display').style.display = 'none';
  document.getElementById('answer-feedback').style.display = 'none';
  appState.currentQuestion = null;
  appState.hasAnswered = false;
});

function updateParticipantLeaderboard(leaderboard) {
  const container = document.getElementById('participant-leaderboard');
  
  if (leaderboard.length === 0) {
    container.innerHTML = '<p class="empty-state">Aucun classement disponible</p>';
    return;
  }

  const top5 = leaderboard.slice(0, 5);
  
  container.innerHTML = top5.map((player, index) => {
    let rankClass = '';
    if (index === 0) rankClass = 'gold';
    else if (index === 1) rankClass = 'silver';
    else if (index === 2) rankClass = 'bronze';

    return `
      <div class="leaderboard-item">
        <div class="rank ${rankClass}">#${player.rank}</div>
        <div class="player-details">
          <div class="player-name">${player.name}</div>
          <div class="player-meta">${player.answeredQuestions} réponse(s)</div>
        </div>
        <div class="player-score">${player.score}</div>
      </div>
    `;
  }).join('');
}

socket.on('site_status_changed', (data) => {
  if (!data.isOpen && appState.role === 'participant') {
    alert('Le site a été fermé par l\'opérateur. Vous allez être déconnecté.');
    location.reload();
  }
});

// Gestion déconnexion
socket.on('disconnect', () => {
  console.log('Déconnecté du serveur');
});

// Initialisation au chargement
document.addEventListener('DOMContentLoaded', () => {
  // Vérifier le statut du site
  fetch('/api/status')
    .then(res => res.json())
    .then(data => {
      console.log('Statut du site:', data.isOpen ? 'Ouvert' : 'Fermé');
    });
});