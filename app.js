// ==========================================
// CONFIGURAÇÃO DO BANCO DE DADOS EM NUVEM
// ==========================================
const SUPABASE_URL = "https://xusrdpuvlksrbmcxiebj.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inh1c3JkcHV2bGtzcmJtY3hpZWJqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIxNDMxNzcsImV4cCI6MjA5NzcxOTE3N30.v-Z2OimRxQ9NPa9RcpJU-xs2Bvxk0dtXbC1WQnebtCM";

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let songs = [];
let setlists = [];
let userRole = localStorage.getItem('iw_role') || 'Membro';

// Função para buscar dados em tempo real da Nuvem
async function fetchCloudData() {
    const { data: cloudSongs, error: songErr } = await supabase.from('songs').select('*').order('title', { ascending: true });
    if (!songErr) songs = cloudSongs || [];

    const { data: cloudSetlists, error: setErr } = await supabase.from('setlists').select('*').order('date', { ascending: false });
    if (!setErr) setlists = cloudSetlists || [];
}

const NOTES_SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// ==========================================
// MOTOR DE TRANSPOSIÇÃO
// ==========================================
function shiftChord(chord, steps) {
    const match = chord.match(/^([A-G][#b]?)(.*)$/);
    if (!match) return chord;
    let root = match[1];
    const ext = match[2];

    const flatToSharp = { 'Db': 'C#', 'Eb': 'D#', 'Gb': 'F#', 'Ab': 'G#', 'Bb': 'A#' };
    if (flatToSharp[root]) root = flatToSharp[root];

    let idx = NOTES_SCALE.indexOf(root);
    if (idx === -1) return chord;

    let newIdx = (idx + steps) % 12;
    if (newIdx < 0) newIdx += 12;
    return NOTES_SCALE[newIdx] + ext;
}

function parseAndHighlightChords(text) {
    const patternStr = '([CDEFGAB][b#]?(?:m|maj|dim|aug|sus)?\\d*(?:[A-Za-z0-9#b]*)*(?:\\/[CDEFGAB][b#]?)?)';
    const chordRegexTest = new RegExp('^' + patternStr + '$');
    const chordRegexReplace = new RegExp('\\b' + patternStr + '\\b', 'g');

    return text.split('\n').map(line => {
        const structuralTokens = line.trim().split(/\s+/);
        if (structuralTokens.length === 0 || structuralTokens[0] === "") return line;
        
        const isChordLine = structuralTokens.every(t => chordRegexTest.test(t));
        if (isChordLine) {
            return line.replace(chordRegexReplace, '<span class="chord">$&</span>');
        }
        return line;
    }).join('\n');
}

// ==========================================
// NAVEGAÇÃO SPA E GERENCIAMENTO DE ESTADO
// ==========================================
const contentArea = document.getElementById('app-content');
let activePage = 'dashboard';
let playlistExecutionQueue = [];
let currentExecutionIndex = 0;
let autoScrollTimer = null;
let scrollSpeed = 35;

async function init() {
    document.getElementById('currentRoleDisplay').innerText = userRole;

    setupGlobalEventListeners();
    populateToneSelectors();
    
    try {
        await fetchCloudData(); 
        renderCurrentPage();
    } catch (error) {
        console.error("Erro na conexão:", error);
        renderCurrentPage(); 
    }
    // CORREÇÃO: Vincula a ação de fechar/cancelar dos modais de Música e Setlist
    document.querySelectorAll('.modal-card button[type="button"], .modal-card .close-modal-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('songModal').classList.add('hidden');
            document.getElementById('setlistModal').classList.add('hidden');
        });
    });
}

function renderCurrentPage() {
    document.querySelectorAll('nav a').forEach(l => {
        l.classList.toggle('active', l.getAttribute('data-page') === activePage);
    });

    if (activePage !== 'ensaio' && activePage !== 'palco') {
        document.body.classList.remove('modo-fullscreen-body');
        if (autoScrollTimer) { clearInterval(autoScrollTimer); autoScrollTimer = null; }
    }

    const query = document.getElementById('globalSearch').value.toLowerCase();
    let filteredSongs = songs.filter(s => s.title.toLowerCase().includes(query) || s.artist.toLowerCase().includes(query));

    if (activePage === 'dashboard') {
        contentArea.innerHTML = `
            <div style="margin-bottom: 24px;">
                <h2>Painel Geral (Nuvem Conectada)</h2>
                <p style="color: var(--text-muted)">Dados sincronizados em tempo real com toda a equipe.</p>
            </div>
            <div class="dashboard-grid">
                <div class="card"><h3>Biblioteca</h3><h1 style="color: var(--primary); font-size: 2.2rem; margin-top: 8px;">${songs.length} Louvores</h1></div>
                <div class="card"><h3>Setlists Criados</h3><h1 style="color: var(--primary); font-size: 2.2rem; margin-top: 8px;">${setlists.length} Ativos</h1></div>
                <div class="card"><h3>Acesso</h3><p style="margin-top: 12px; font-weight: 600; color: var(--primary-light);"><i class="ri-shield-user-line"></i> Modo ${userRole}</p></div>
            </div>
            <div class="card">
                <h3 style="margin-bottom: 12px;">Minhas Músicas Favoritas</h3>
                <div id="dashFavs"></div>
            </div>
        `;
        const favs = songs.filter(s => s.favorite);
        const box = document.getElementById('dashFavs');
        if(!favs.length) box.innerHTML = `<p style="color:var(--text-muted)">Nenhum item favoritado ainda.</p>`;
        else favs.forEach(f => { box.innerHTML += `<div style="padding: 8px 0; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between;"><span>${f.title}</span> <span class="tag">${f.tone}</span></div>`; });

    } else if (activePage === 'biblioteca') {
        contentArea.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;">
                <h2>Biblioteca Global</h2>
                ${userRole !== 'Membro' ? `<button class="btn-primary" id="addSongBtn"><i class="ri-add-line"></i> Adicionar Louvor</button>` : ''}
            </div>
            <div id="libBox"></div>
        `;
        const box = document.getElementById('libBox');
        filteredSongs.forEach(s => {
            box.innerHTML += `
                <div class="song-list-item">
                    <div class="song-clickable-area" data-id="${s.id}" style="cursor: pointer; flex: 1;">
                        <h4>${s.title}</h4>
                        <div class="song-info-meta"><span>${s.artist}</span> <span class="tag">${s.tone}</span> <span class="tag">${s.category}</span></div>
                    </div>
                    <div style="display: flex; gap: 6px;">
                        <button class="icon-btn toggle-fav ${s.favorite?'favorited':''}" data-id="${s.id}"><i class="ri-heart-${s.favorite?'fill':'line'}"></i></button>
                        ${userRole !== 'Membro' ? `
                            <button class="icon-btn edit-song" data-id="${s.id}"><i class="ri-edit-line"></i></button>
                            <button class="icon-btn duplicate-song" data-id="${s.id}"><i class="ri-file-copy-line"></i></button>
                            ${userRole === 'Administrador' ? `<button class="icon-btn delete-song" data-id="${s.id}"><i class="ri-delete-bin-line"></i></button>` : ''}
                        ` : ''}
                    </div>
                </div>
            `;
        });

    } else if (activePage === 'setlists') {
        contentArea.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;">
                <h2>Setlists do Ministério</h2>
                ${userRole !== 'Membro' ? `<button class="btn-primary" id="addSetlistBtn"><i class="ri-add-line"></i> Novo Roteiro</button>` : ''}
            </div>
            <div id="setBox"></div>
        `;
        const box = document.getElementById('setBox');
        setlists.forEach(set => {
            const innerSongs = set.songIds.map(id => songs.find(s => s.id.toString() === id.toString())).filter(Boolean);
            box.innerHTML += `
                <div class="card" style="margin-bottom: 16px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <div>
                            <h3>${set.name}</h3>
                            <p style="font-size:0.8rem; color:var(--text-muted)">${set.date} às ${set.time} | Dirigido por ${set.leader}</p>
                        </div>
                        <div style="display:flex; gap:6px;">
                            <button class="print-setlist-btn" title="Imprimir"><i class="ri-printer-line"></i></button>
                            ${userRole !== 'Membro' ? `
                                <button class="edit-setlist" data-id="${set.id}"><i class="ri-edit-line"></i></button>
                                <button class="delete-setlist" data-id="${set.id}"><i class="ri-delete-bin-line"></i></button>
                            ` : ''}
                        </div>
                    </div>
                    <div>
                        ${innerSongs.map((s, i) => `<div style="padding: 8px; background: var(--bg-color); margin-top: 4px; border-radius: 6px; display: flex; justify-content: space-between;"><span>${i+1}. ${s.title}</span> <span class="tag">${s.tone}</span></div>`).join('')}
                    </div>
                </div>
            `;
        });

    } else if (activePage === 'ensaio' || activePage === 'palco') {
        renderLiveSelectionScreen();
    }
}

function renderLiveSelectionScreen() {
    contentArea.innerHTML = `
        <div style="max-width: 600px; margin: 40px auto;">
            <h2 style="margin-bottom: 12px; text-align: center;">Modo ${activePage.toUpperCase()}</h2>
            <p style="color: var(--text-muted); text-align: center; margin-bottom: 30px;">Selecione um roteiro sincronizado para iniciar.</p>
            
            <div class="card" style="margin-bottom: 20px;">
                <h4 style="margin-bottom: 10px;">Executar a partir de um Setlist:</h4>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    ${setlists.map(set => `<button class="btn start-live-btn" data-type="setlist" data-id="${set.id}" style="justify-content: flex-start;"><i class="ri-play-list-line"></i> ${set.name}</button>`).join('')}
                </div>
            </div>

            <div class="card">
                <h4 style="margin-bottom: 10px;">Ou tocar todas as músicas do banco:</h4>
                <button class="btn btn-primary start-live-btn" data-type="all" style="width: 100%; justify-content: center;"><i class="ri-play-circle-line"></i> Iniciar com Todas as Músicas</button>
            </div>
        </div>
    `;
}

window.startLiveExecution = function(type, id) {
    if (type === 'all') {
        playlistExecutionQueue = [...songs];
    } else {
        const targetSet = setlists.find(s => s.id.toString() === id.toString());
        if (targetSet) {
            playlistExecutionQueue = targetSet.songIds.map(sId => songs.find(s => s.id.toString() === sId.toString())).filter(Boolean);
        }
    }

    if (playlistExecutionQueue.length === 0) {
        alert("A fonte selecionada não possui músicas válidas.");
        return;
    }

    currentExecutionIndex = 0;
    renderFullscreenLiveDisplay();
};

function renderFullscreenLiveDisplay() {
    document.body.classList.add('modo-fullscreen-body');
    const song = playlistExecutionQueue[currentExecutionIndex];

    contentArea.innerHTML = `
        <div class="stage-panel">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 20px;">
                <div>
                    <span class="tag" style="background: var(--primary); color: white; border: none;">${activePage.toUpperCase()} | ${currentExecutionIndex + 1} de ${playlistExecutionQueue.length}</span>
                    <h1 style="font-size: 2rem; margin-top: 6px;">${song.title}</h1>
                    <p style="color: var(--text-muted); font-size: 0.9rem;">${song.artist} | Tom Original: <strong>${song.tone}</strong> ${song.bpm ? `| BPM: <strong>${song.bpm}</strong>` : ''}</p>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button id="liveScrollBtn" class="btn"><i class="ri-play-line"></i> Rolagem</button>
                    <button id="livePrevBtn" class="btn" ${currentExecutionIndex === 0 ? 'disabled' : ''}><i class="ri-arrow-left-s-line"></i> Ant.</button>
                    <button id="liveNextBtn" class="btn" ${currentExecutionIndex === playlistExecutionQueue.length - 1 ? 'disabled' : ''}>Próx. <i class="ri-arrow-right-s-line"></i></button>
                    <button id="liveExitBtn" class="btn" style="background: #EF4444; border: none; color: white;"><i class="ri-close-circle-line"></i> Fechar</button>
                </div>
            </div>
            <pre class="cifra-container" id="liveFullscreenBlock" style="border: none; background: transparent;">${parseAndHighlightChords(song.chords)}</pre>
        </div>
    `;

    if (activePage === 'palco') {
        const textBlock = document.getElementById('liveFullscreenBlock');
        textBlock.style.fontSize = "24px";
        textBlock.style.lineHeight = "2.1";
    }

    document.getElementById('liveScrollBtn').addEventListener('click', (e) => {
        const scrollableContainer = document.getElementById('app-content');
        
        if (autoScrollTimer) {
            clearInterval(autoScrollTimer);
            autoScrollTimer = null;
            e.currentTarget.innerHTML = `<i class="ri-play-line"></i> Rolagem`;
            triggerNotification("Rolagem suspensa.");
        } else {
            if (scrollableContainer) {
                autoScrollTimer = setInterval(() => { 
                    scrollableContainer.scrollTop += 1; 
                }, scrollSpeed);
                e.currentTarget.innerHTML = `<i class="ri-pause-line"></i> Pausar`;
                triggerNotification("Rolagem iniciada.");
            }
        }
    });

    document.getElementById('livePrevBtn').addEventListener('click', () => { if(currentExecutionIndex > 0) window.navigateLive(-1); });
    document.getElementById('liveNextBtn').addEventListener('click', () => { if(currentExecutionIndex < playlistExecutionQueue.length - 1) window.navigateLive(1); });
    document.getElementById('liveExitBtn').addEventListener('click', () => { window.exitLiveMode(); });
}

window.navigateLive = function(direction) {
    if (autoScrollTimer) { clearInterval(autoScrollTimer); autoScrollTimer = null; }
    const scrollableContainer = document.getElementById('app-content');
    if (scrollableContainer) scrollableContainer.scrollTop = 0;
    currentExecutionIndex += direction;
    renderFullscreenLiveDisplay();
};

window.exitLiveMode = function() {
    if (autoScrollTimer) { clearInterval(autoScrollTimer); autoScrollTimer = null; }
    document.body.classList.remove('modo-fullscreen-body');
    activePage = 'dashboard';
    renderCurrentPage();
};

window.viewSongDetail = function(id) {
    const song = songs.find(s => s.id.toString() === id.toString());
    if(!song) return;

    contentArea.innerHTML = `
        <div style="margin-bottom: 16px;"><button id="detBackBtn" class="btn"><i class="ri-arrow-left-line"></i> Voltar</button></div>
        <div class="card">
            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 14px; align-items: center;">
                <div>
                    <h2>${song.title}</h2>
                    <p style="color: var(--text-muted)">${song.artist} | Categoria: ${song.category}</p>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; background: var(--bg-color); padding: 8px; border-radius: 8px;">
                    <button id="detDown" class="btn-primary" style="padding: 4px 8px;">- ½</button>
                    <span id="detTone" class="tag" style="font-size: 1rem;">${song.tone}</span>
                    <button id="detUp" class="btn-primary" style="padding: 4px 8px;">+ ½</button>
                </div>
            </div>
            <pre class="cifra-container" id="detBlock">${parseAndHighlightChords(song.chords)}</pre>
        </div>
    `;

    document.getElementById('detBackBtn').addEventListener('click', () => { window.backToLib(); });

    document.getElementById('detUp').addEventListener('click', () => {
        document.querySelectorAll('#detBlock .chord').forEach(c => c.innerText = shiftChord(c.innerText, 1));
        document.getElementById('detTone').innerText = shiftChord(document.getElementById('detTone').innerText, 1);
    });
    document.getElementById('detDown').addEventListener('click', () => {
        document.querySelectorAll('#detBlock .chord').forEach(c => c.innerText = shiftChord(c.innerText, -1));
        document.getElementById('detTone').innerText = shiftChord(document.getElementById('detTone').innerText, -1);
    });
};

window.backToLib = function() { activePage = 'biblioteca'; renderCurrentPage(); };
window.printSetlist = function() { triggerNotification("Preparando folha..."); setTimeout(() => window.print(), 300); };

// ==========================================
// CAPTURA DE EVENTOS GLOBAIS
// ==========================================
function setupGlobalEventListeners() {
    document.querySelectorAll('.nav-link').forEach(l => {
        l.addEventListener('click', (e) => {
            e.preventDefault();
            activePage = e.currentTarget.getAttribute('data-page');
            renderCurrentPage();
        });
    });

    document.getElementById('globalSearch').addEventListener('input', () => {
        if(activePage === 'biblioteca' || activePage === 'dashboard') renderCurrentPage();
    });

    document.getElementById('themeToggle').addEventListener('click', () => {
        const isLight = document.documentElement.getAttribute('data-theme') === 'light';
        document.documentElement.setAttribute('data-theme', isLight ? 'dark' : 'light');
    });

    document.getElementById('userProfileSelector').addEventListener('click', async () => {
        const current = userRole;
        let target = 'Membro';
        
        if (current === 'Membro') target = 'Líder';
        else if (current === 'Líder') target = 'Administrador';
        else target = 'Membro';

        if (target === 'Membro') {
            userRole = 'Membro';
            document.getElementById('currentRoleDisplay').innerText = userRole;
            localStorage.setItem('iw_role', userRole);
            renderCurrentPage();
            triggerNotification("Alterado para Membro (Apenas Leitura)");
            return;
        }

        const inputPass = prompt(`Digite a senha secreta para acessar o nível [${target}]:`);
        if (!inputPass) return;

        triggerNotification("Validando credenciais...");

        const { data, error } = await supabase
            .from('role_passwords')
            .select('*')
            .eq('role', target)
            .eq('password', inputPass);

        if (data && data.length > 0) {
            userRole = target;
            document.getElementById('currentRoleDisplay').innerText = userRole;
            localStorage.setItem('iw_role', userRole);
            renderCurrentPage();
            triggerNotification(`Acesso liberado: ${target}!`);
        } else {
            alert("❌ Senha incorreta para este nível de acesso.");
        }
    });

    document.getElementById('songForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('songId').value || Date.now().toString();
        const payload = {
            id: id,
            title: document.getElementById('formSongTitle').value,
            artist: document.getElementById('formSongArtist').value,
            category: document.getElementById('formSongCategory').value,
            tone: document.getElementById('formSongTone').value,
            bpm: document.getElementById('formSongBpm').value,
            chords: document.getElementById('formSongChords').value,
            notes: document.getElementById('formSongNotes').value,
            favorite: document.getElementById('songId').value ? (songs.find(s=>s.id.toString()===id.toString())?.favorite || false) : false
        };

        triggerNotification("Salvando na nuvem...");
        await supabase.from('songs').upsert(payload);
        await fetchCloudData();
        renderCurrentPage();
        document.getElementById('songModal').classList.add('hidden');
        triggerNotification("Sincronizado com sucesso!");
    });

    document.getElementById('setlistForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('setlistId').value || Date.now().toString();
        const ids = Array.from(document.querySelectorAll('.setlist-song-checkbox:checked')).map(c => c.value);
        if(!ids.length) return alert("Selecione alguma música.");

        const payload = {
            id: id,
            name: document.getElementById('formSetlistName').value,
            date: document.getElementById('formSetlistDate').value,
            time: document.getElementById('formSetlistTime').value,
            leader: document.getElementById('formSetlistLeader').value,
            songIds: ids
        };

        triggerNotification("Fixando roteiro...");
        await supabase.from('setlists').upsert(payload);
        await fetchCloudData();
        renderCurrentPage();
        document.getElementById('setlistModal').classList.add('hidden');
        triggerNotification("Roteiro salvo em nuvem!");
    });

    contentArea.addEventListener('click', async (e) => {
        const target = e.target;
        const btn = target.closest('button');
        const songClick = target.closest('.song-clickable-area');

        if (songClick) {
            const sid = songClick.getAttribute('data-id');
            window.viewSongDetail(sid);
            return;
        }

        if(!btn) return;

        if (btn.classList.contains('start-live-btn')) {
            const type = btn.getAttribute('data-type');
            const id = btn.getAttribute('data-id');
            window.startLiveExecution(type, id);
            return;
        }

        if (btn.classList.contains('print-setlist-btn')) {
            window.printSetlist();
            return;
        }

        if(btn.id === 'addSongBtn') openSongModal();
        if(btn.id === 'addSetlistBtn') openSetlistModal();

        if(btn.classList.contains('toggle-fav')) {
            const sid = btn.getAttribute('data-id');
            const s = songs.find(x => x.id.toString() === sid.toString());
            if(s) {
                s.favorite = !s.favorite;
                await supabase.from('songs').update({ favorite: s.favorite }).eq('id', sid);
                renderCurrentPage();
            }
        }
        if(btn.classList.contains('delete-song')) {
            if(confirm("Remover cifra permanentemente da nuvem?")) {
                const sid = btn.getAttribute('data-id');
                await supabase.from('songs').delete().eq('id', sid);
                await fetchCloudData();
                renderCurrentPage();
            }
        }
        if(btn.classList.contains('edit-song')) {
            const s = songs.find(x => x.id.toString() === btn.getAttribute('data-id').toString());
            if(s) openSongModal(s);
        }
        if(btn.classList.contains('duplicate-song')) {
            const s = songs.find(x => x.id.toString() === btn.getAttribute('data-id').toString());
            if(s) {
                triggerNotification("Duplicating...");
                await supabase.from('songs').insert({...s, id: Date.now().toString(), title: s.title + " (Cópia)"});
                await fetchCloudData();
                renderCurrentPage();
            }
        }
        if(btn.classList.contains('delete-setlist')) {
            if(confirm("Remover setlist permanente da nuvem?")) {
                const sid = btn.getAttribute('data-id');
                await supabase.from('setlists').delete().eq('id', sid);
                await fetchCloudData();
                renderCurrentPage();
            }
        }
        if(btn.classList.contains('edit-setlist')) {
            const s = setlists.find(x => x.id.toString() === btn.getAttribute('data-id').toString());
            if(s) openSetlistModal(s);
        }
    });
}

function openSongModal(song = null) {
    document.getElementById('songForm').reset();
    document.getElementById('songId').value = song ? song.id : '';
    if(song) {
        document.getElementById('formSongTitle').value = song.title;
        document.getElementById('formSongArtist').value = song.artist;
        document.getElementById('formSongCategory').value = song.category;
        document.getElementById('formSongTone').value = song.tone;
        document.getElementById('formSongBpm').value = song.bpm;
        document.getElementById('formSongChords').value = song.chords;
        document.getElementById('formSongNotes').value = song.notes;
    }
    document.getElementById('songModal').classList.remove('hidden');
}

function openSetlistModal(set = null) {
    document.getElementById('setlistForm').reset();
    document.getElementById('setlistId').value = set ? set.id : '';
    const selector = document.getElementById('setlistSongsSelector');
    selector.innerHTML = '';
    songs.forEach(s => {
        const has = set && set.songIds.includes(s.id) ? 'checked' : '';
        selector.innerHTML += `<div class="selector-item"><input type="checkbox" value="${s.id}" ${has} class="setlist-song-checkbox" id="c-${s.id}"><label for="c-${s.id}">${s.title}</label></div>`;
    });
    if(set) {
        document.getElementById('formSetlistName').value = set.name;
        document.getElementById('formSetlistDate').value = set.date;
        document.getElementById('formSetlistTime').value = set.time;
        document.getElementById('formSetlistLeader').value = set.leader;
    }
    document.getElementById('setlistModal').classList.remove('hidden');
}

function populateToneSelectors() {
    const select = document.getElementById('formSongTone');
    if(select) {
        select.innerHTML = '';
        NOTES_SCALE.forEach(t => { select.innerHTML += `<option value="${t}">${t}</option><option value="${t}m">${t}m</option>`; });
    }
}

function triggerNotification(msg) {
    const toast = document.getElementById('notificationToast');
    document.getElementById('notificationText').innerText = msg;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 2500);
}

window.onload = init;