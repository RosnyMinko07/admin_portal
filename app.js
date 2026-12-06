// ============================================================
// TONTI ADMIN PORTAL — JAVASCRIPT LOGIC (SUPABASE CONNECTED)
// ============================================================

const SUPABASE_URL = "https://lyfmgbxkrzbxfsvnbhck.supabase.co";
const SUPABASE_KEY = "sb_publishable_4JrRsL6ziYiq5QEXV1grKQ_aa1KHJ3_";

// Initialisation du client Supabase CDN
const supabaseClient = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

// Données affichées : uniquement celles lues dans la base, jamais d'exemple.
// (Les noms de variables « demo… » sont gardés pour le reste du fichier.)
let demoSubscribers = [];
let demoTontines = [];
let demoUsers = [];

// Échappe le texte avant de l'insérer en HTML : noms de tontines, noms et
// numéros sont saisis par les utilisateurs et ne doivent jamais être
// interprétés comme du code dans la session d'un administrateur.
function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}

document.addEventListener("DOMContentLoaded", () => {
    initApp();
});

function initApp() {
    setupLoginForm();
    setupNavigation();
    setupModal();
    renderTables();
}

// 1. CONNEXION DES ADMINISTRATEURS : COMPTE GOOGLE UNIQUEMENT
// Le portail ne décide rien seul : c'est la base (fonction est_admin) qui
// confirme qu'il s'agit d'une session Google d'un profil administrateur.
const LIBELLE_BOUTON = `<i class="fa-brands fa-google"></i> <span>Se connecter avec Google</span>`;

function afficherErreurConnexion(message) {
    const banner = document.getElementById("login-error");
    if (banner) {
        banner.innerText = message;
        banner.style.display = "block";
    }
    const btn = document.getElementById("btn-login");
    if (btn) btn.innerHTML = LIBELLE_BOUTON;
}

function afficherDashboard() {
    document.getElementById("login-container").classList.add("hidden");
    document.getElementById("dashboard-container").classList.remove("hidden");
    fetchLiveSupabaseData();
}

// Au retour de Google (ou au rechargement), vérifie la session ouverte.
async function verifierSessionAdmin() {
    // Échec côté Google/Supabase : l'erreur revient dans l'adresse de la page.
    const params = new URLSearchParams(
        window.location.hash.slice(1) || window.location.search.slice(1)
    );
    const erreurRetour = params.get("error_description") || params.get("error");
    if (erreurRetour) {
        history.replaceState(null, "", window.location.pathname);
        let message = erreurRetour;
        try { message = decodeURIComponent(erreurRetour); } catch (_) { /* déjà lisible */ }
        afficherErreurConnexion("Connexion Google refusée : " + message);
        return;
    }

    const { data } = await supabaseClient.auth.getSession();
    if (!data.session) return;

    // Étape 1 : session Google d'un profil administrateur ?
    const { data: estAdminGoogle, error } = await supabaseClient.rpc('est_admin_google');
    if (error || estAdminGoogle !== true) {
        await supabaseClient.auth.signOut();
        afficherErreurConnexion(
            "Ce compte Google n'a pas les droits administrateur TONTI."
        );
        return;
    }

    // Étape 2 : code de l'application d'authentification (niveau aal2).
    const { data: niveau } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
    if (niveau && niveau.currentLevel === 'aal2') {
        await ouvrirDashboardSiAdmin();
    } else {
        await demarrerEtapeCode();
    }
}

// Ouvre le dashboard seulement si la base confirme les droits complets.
async function ouvrirDashboardSiAdmin() {
    const { data: estAdmin, error } = await supabaseClient.rpc('est_admin');
    if (error || estAdmin !== true) {
        await supabaseClient.auth.signOut();
        masquerEtapeCode();
        afficherErreurConnexion("Droits administrateur non confirmés. Reconnectez-vous.");
        return;
    }
    masquerEtapeCode();
    afficherDashboard();
}

// --- 2e étape : code à 6 chiffres (Google Authenticator, etc.) ---
let facteurMfa = null;

function afficherErreurCode(message) {
    const banner = document.getElementById("mfa-error");
    banner.innerText = message;
    banner.style.display = message ? "block" : "none";
}

function masquerEtapeCode() {
    document.getElementById("mfa-step").classList.add("hidden");
    document.getElementById("login-form").classList.remove("hidden");
}

async function demarrerEtapeCode() {
    document.getElementById("login-form").classList.add("hidden");
    document.getElementById("mfa-step").classList.remove("hidden");
    afficherErreurCode("");

    const { data: facteurs, error } = await supabaseClient.auth.mfa.listFactors();
    if (error) {
        afficherErreurCode("Impossible de lire vos facteurs de sécurité : " + error.message);
        return;
    }

    const verifie = (facteurs.totp || []).find(f => f.status === 'verified');
    if (verifie) {
        // Connexion habituelle : on demande le code.
        facteurMfa = verifie.id;
        document.getElementById("mfa-intro").innerText =
            "Saisissez le code à 6 chiffres affiché dans votre application d'authentification.";
        document.getElementById("mfa-enrolement").classList.add("hidden");
    } else {
        // Première connexion : on retire un éventuel enrôlement inachevé,
        // puis on affiche le QR code à scanner.
        for (const f of (facteurs.all || [])) {
            if (f.factor_type === 'totp' && f.status !== 'verified') {
                await supabaseClient.auth.mfa.unenroll({ factorId: f.id });
            }
        }
        const { data: enrol, error: errEnrol } = await supabaseClient.auth.mfa.enroll({
            factorType: 'totp',
            friendlyName: 'TONTI Admin'
        });
        if (errEnrol) {
            afficherErreurCode("Activation de la double authentification impossible : " + errEnrol.message);
            return;
        }
        facteurMfa = enrol.id;
        document.getElementById("mfa-intro").innerText =
            "Première connexion : scannez ce QR code avec Google Authenticator " +
            "(ou une application similaire), puis saisissez le code affiché.";
        document.getElementById("mfa-qr").src = enrol.totp.qr_code;
        document.getElementById("mfa-cle").innerText = enrol.totp.secret;
        document.getElementById("mfa-enrolement").classList.remove("hidden");
    }
    document.getElementById("mfa-code").value = "";
    document.getElementById("mfa-code").focus();
}

async function validerCode() {
    const code = document.getElementById("mfa-code").value.trim();
    if (!/^\d{6}$/.test(code)) {
        afficherErreurCode("Saisissez les 6 chiffres du code.");
        return;
    }
    const btn = document.getElementById("btn-mfa");
    btn.disabled = true;
    const { error } = await supabaseClient.auth.mfa.challengeAndVerify({
        factorId: facteurMfa,
        code
    });
    btn.disabled = false;
    if (error) {
        afficherErreurCode("Code incorrect ou expiré. Réessayez avec le code affiché.");
        document.getElementById("mfa-code").value = "";
        return;
    }
    await ouvrirDashboardSiAdmin();
}

function setupLoginForm() {
    const btnLogin = document.getElementById("btn-login");

    if (!supabaseClient) {
        afficherErreurConnexion("Service d'authentification indisponible. Réessayez plus tard.");
        if (btnLogin) btnLogin.disabled = true;
        return;
    }

    btnLogin.addEventListener("click", async () => {
        const banner = document.getElementById("login-error");
        if (banner) banner.style.display = "none";
        btnLogin.innerHTML = `<span>Redirection vers Google...</span> <div class="spinner"></div>`;

        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: 'google',
            // Retour sur cette page après la connexion Google.
            options: { redirectTo: window.location.origin + window.location.pathname }
        });
        if (error) {
            afficherErreurConnexion("Connexion Google impossible : " + error.message);
        }
    });

    document.getElementById("btn-mfa").addEventListener("click", validerCode);
    document.getElementById("mfa-code").addEventListener("keydown", (e) => {
        if (e.key === "Enter") validerCode();
    });
    document.getElementById("btn-mfa-annuler").addEventListener("click", async () => {
        await supabaseClient.auth.signOut();
        masquerEtapeCode();
    });

    verifierSessionAdmin().catch(() =>
        afficherErreurConnexion("Erreur de connexion au serveur. Réessayez.")
    );
}


// 2. RECUPERATION DES DONNEES REELLES DEPUIS SUPABASE (PRODUCTION)
async function fetchLiveSupabaseData() {
    if (!supabaseClient) return;

    // Un admin connecté ne doit jamais voir les données de démonstration.
    demoUsers = [];
    demoTontines = [];
    demoSubscribers = [];
    renderTables();

    try {
        // Tout est lu en parallèle ; la RLS n'ouvre ces tables qu'à un admin.
        const [usersRes, tontinesRes, membresRes, subsRes, cotisRes] = await Promise.all([
            supabaseClient.from('utilisateurs')
                .select('id, nom, telephone, role, cree_a, abonnement_forfait, abonnement_statut, abonnement_expire_le, abonnement_resilie_le, essai_gratuit_utilise'),
            supabaseClient.from('tontines')
                .select('id, nom, montant_cotisation, president_telephone, est_active, cree_a'),
            supabaseClient.from('membres_tontine').select('tontine_id, statut'),
            supabaseClient.from('abonnements_saas')
                .select('id, telephone_president, forfait, montant, statut, expire_le, cree_a, numero_facture, resilie_le')
                .order('cree_a', { ascending: false }),
            supabaseClient.from('cotisations').select('montant, paye, paye_le').eq('paye', true)
        ]);
        const erreur = [usersRes, tontinesRes, membresRes, subsRes, cotisRes].find(r => r.error);
        if (erreur) throw erreur.error;

        const users = usersRes.data || [];
        const tontines = tontinesRes.data || [];
        const membres = membresRes.data || [];
        const subs = subsRes.data || [];
        const cotisations = cotisRes.data || [];
        const now = new Date();
        const nomDe = new Map(users.map(u => [u.telephone, u.nom]));

        // Membres non exclus par tontine (la cagnotte d'un tour = cotisation ×
        // membres non exclus, hors bénéficiaire du tour, comme dans l'app).
        const actifsParTontine = new Map();
        for (const m of membres) {
            if (EXCLUS.includes(m.statut)) continue;
            actifsParTontine.set(m.tontine_id, (actifsParTontine.get(m.tontine_id) || 0) + 1);
        }

        demoUsers = users
            .slice()
            .sort((a, b) => new Date(b.cree_a || 0) - new Date(a.cree_a || 0))
            .map(u => ({
                id: u.id,
                rawName: u.nom || '',
                expireIso: u.abonnement_expire_le,
                name: u.nom || 'Sans nom',
                phone: u.telephone,
                role: u.role || 'membre',
                joined: u.cree_a ? new Date(u.cree_a).toLocaleDateString('fr-FR') : '—',
                forfaitActif: forfaitEnCours(u, now),
                forfait: u.abonnement_forfait,
                resilie: !!u.abonnement_resilie_le && forfaitEnCours(u, now),
                expires: u.abonnement_expire_le ? new Date(u.abonnement_expire_le).toLocaleDateString('fr-FR') : '',
                essaiUtilise: !!u.essai_gratuit_utilise
            }));

        demoTontines = tontines.map(t => {
            const montant = t.montant_cotisation || 0;
            const nbMembres = actifsParTontine.get(t.id) || 0;
            return {
                id: t.id,
                name: t.nom,
                president: nomDe.get(t.president_telephone) || t.president_telephone,
                amount: fcfa(montant),
                members: nbMembres,
                pot: fcfa(montant * Math.max(0, nbMembres - 1)),
                status: t.est_active ? 'Active' : 'Terminée',
                active: !!t.est_active
            };
        });

        demoSubscribers = subs.map(s => {
            const expire = s.expire_le ? new Date(s.expire_le) : null;
            const enCours = ['actif', 'active'].includes(s.statut) && (!expire || expire > now);
            return {
                id: s.id,
                expireIso: s.expire_le,
                name: nomDe.get(s.telephone_president) || 'Président',
                phone: s.telephone_president,
                tier: s.forfait || 'mboolo',
                amount: s.montant || 0,
                expires: expire ? expire.toLocaleDateString('fr-FR') : 'Indéterminée',
                invoice: s.numero_facture || '',
                // Résilié : reste actif jusqu'à la date de fin, puis n'est pas renouvelé.
                status: s.statut === 'annule' ? 'annule' : !enCours ? 'expire' : s.resilie_le ? 'resilie' : 'actif'
            };
        });

        renderDashboard({ users, tontines, membres: actifsParTontine, subs, cotisations, now });
        renderTables();
        chargerRecuperations();
        chargerAvis();
    } catch (e) {
        console.error("Lecture des données impossible :", e);
        ['stat-revenue-sub', 'stat-presidents-sub', 'stat-members-sub', 'stat-volume-sub']
            .forEach(id => setText(id, 'Données indisponibles'));
    }
}

const EXCLUS = ['exclu', 'excluded'];

// ---------- Demandes de récupération de compte ----------
let demandesRecup = [];
const STATUTS_RECUP = { en_attente: 'En attente', traitee: 'Traitée', refusee: 'Refusée' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function chargerRecuperations() {
    const body = document.getElementById('recup-table-body');
    if (!supabaseClient || !body) return;
    const { data, error } = await supabaseClient
        .from('demandes_recuperation')
        .select('id, nom, telephone, ancien_email, contact, message, statut, cree_a')
        .order('cree_a', { ascending: false })
        .limit(200);
    if (error) {
        console.error('Demandes de récupération :', error);
        body.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#94A3B8;">Lecture impossible</td></tr>`;
        return;
    }
    demandesRecup = data || [];
    renderRecuperations();
}

function renderRecuperations() {
    const body = document.getElementById('recup-table-body');
    const badge = document.getElementById('recup-badge');
    const enAttente = demandesRecup.filter(d => d.statut === 'en_attente').length;
    if (badge) {
        badge.textContent = String(enAttente);
        badge.classList.toggle('hidden', enAttente === 0);
    }
    if (!body) return;
    if (demandesRecup.length === 0) {
        body.innerHTML = `<tr><td colspan="8" style="text-align:center; color:#94A3B8;">Aucune demande pour le moment</td></tr>`;
        return;
    }
    body.innerHTML = demandesRecup.map((d, idx) => `
        <tr>
            <td>${esc(new Date(d.cree_a).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))}</td>
            <td><strong>${esc(d.nom)}</strong></td>
            <td>${esc(d.telephone)}</td>
            <td>${d.ancien_email ? esc(d.ancien_email) : '<span class="muted-dash">—</span>'}</td>
            <td>${esc(d.contact)}</td>
            <td style="max-width:260px; white-space:normal;">${d.message ? esc(d.message) : '<span class="muted-dash">—</span>'}</td>
            <td><span class="badge ${d.statut === 'en_attente' ? 'pending' : d.statut === 'traitee' ? 'actif' : 'expire'}">${esc(STATUTS_RECUP[d.statut] || d.statut)}</span></td>
            <td style="white-space:nowrap;">${d.statut === 'en_attente' ? `
                <button class="btn-primary-sm" onclick="rattacherRecup(${idx})">Rattacher un e-mail</button>
                <button class="btn-secondary-sm" onclick="changerStatutRecup(${idx}, 'refusee')">Refuser</button>`
                : `<button class="btn-secondary-sm" onclick="changerStatutRecup(${idx}, 'en_attente')">Rouvrir</button>`}
            </td>
        </tr>
    `).join('');
}

// Rattache l'e-mail donné au profil du numéro (fonction admin_rattacher_compte),
// puis marque la demande comme traitée.
window.rattacherRecup = async function (idx) {
    const d = demandesRecup[idx];
    if (!d) return;
    const propose = EMAIL_RE.test(d.contact) ? d.contact : '';
    const email = (prompt(
        `Rattacher le compte ${d.telephone} (${d.nom}) à quel e-mail ?\n\n` +
        `La personne doit d'abord avoir demandé un code de connexion avec cette adresse dans l'application.`,
        propose
    ) || '').trim().toLowerCase();
    if (!email) return;
    if (!EMAIL_RE.test(email)) { alert('Adresse e-mail invalide.'); return; }
    try {
        const { error } = await supabaseClient.rpc('admin_rattacher_compte', { p_telephone: d.telephone, p_email: email });
        if (error) throw error;
        await changerStatutRecup(idx, 'traitee', true);
        alert(`Compte ${d.telephone} rattaché à ${email}. La personne peut se connecter avec cet e-mail.`);
    } catch (err) {
        alert('Échec : ' + (err.message || err));
    }
};

window.changerStatutRecup = async function (idx, statut, silencieux = false) {
    const d = demandesRecup[idx];
    if (!d) return;
    if (!silencieux && statut === 'refusee' && !confirm(`Refuser la demande de ${d.nom} (${d.telephone}) ?`)) return;
    const { error } = await supabaseClient.from('demandes_recuperation').update({ statut }).eq('id', d.id);
    if (error) { alert('Échec : ' + error.message); return; }
    d.statut = statut;
    renderRecuperations();
};

// ---------- Avis envoyés depuis le site ----------
let listeAvis = [];
const STATUTS_AVIS = { en_attente: 'En attente', publie: 'Publié', refuse: 'Refusé' };

async function chargerAvis() {
    const body = document.getElementById('avis-table-body');
    if (!supabaseClient || !body) return;
    const { data, error } = await supabaseClient
        .from('avis')
        .select('id, prenom, ville, note, commentaire, statut, cree_a')
        .order('cree_a', { ascending: false })
        .limit(300);
    if (error) {
        console.error('Avis :', error);
        body.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#94A3B8;">Lecture impossible</td></tr>`;
        return;
    }
    listeAvis = data || [];
    renderAvis();
}

function renderAvis() {
    const body = document.getElementById('avis-table-body');
    const badge = document.getElementById('avis-badge');
    const enAttente = listeAvis.filter(a => a.statut === 'en_attente').length;
    if (badge) {
        badge.textContent = String(enAttente);
        badge.classList.toggle('hidden', enAttente === 0);
    }
    if (!body) return;
    if (listeAvis.length === 0) {
        body.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#94A3B8;">Aucun avis pour le moment</td></tr>`;
        return;
    }
    body.innerHTML = listeAvis.map((a, idx) => `
        <tr>
            <td>${esc(new Date(a.cree_a).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }))}</td>
            <td><strong>${esc(a.prenom)}</strong></td>
            <td>${a.ville ? esc(a.ville) : '<span class="muted-dash">—</span>'}</td>
            <td class="avis-note" title="${esc(a.note)} sur 5">${'★'.repeat(a.note)}${'☆'.repeat(5 - a.note)}</td>
            <td style="max-width:340px; white-space:normal;">${esc(a.commentaire)}</td>
            <td><span class="badge ${a.statut === 'en_attente' ? 'pending' : a.statut === 'publie' ? 'actif' : 'expire'}">${esc(STATUTS_AVIS[a.statut] || a.statut)}</span></td>
            <td style="white-space:nowrap;">
                ${a.statut !== 'publie' ? `<button class="btn-primary-sm" onclick="modererAvis(${idx}, 'publie')">Publier</button>` : ''}
                ${a.statut === 'publie' ? `<button class="btn-secondary-sm" onclick="modererAvis(${idx}, 'en_attente')">Retirer</button>` : ''}
                ${a.statut === 'en_attente' ? `<button class="btn-secondary-sm" onclick="modererAvis(${idx}, 'refuse')">Refuser</button>` : ''}
                <button class="btn-secondary-sm" title="Supprimer définitivement" onclick="supprimerAvis(${idx})"><i class="fa-solid fa-trash"></i></button>
            </td>
        </tr>
    `).join('');
}

window.modererAvis = async function (idx, statut) {
    const a = listeAvis[idx];
    if (!a) return;
    const { error } = await supabaseClient.from('avis')
        .update({ statut, modere_le: new Date().toISOString() }).eq('id', a.id);
    if (error) { alert('Échec : ' + error.message); return; }
    a.statut = statut;
    renderAvis();
};

window.supprimerAvis = async function (idx) {
    const a = listeAvis[idx];
    if (!a) return;
    if (!confirm(`Supprimer définitivement l'avis de ${a.prenom} ? Cette action ne peut pas être annulée.`)) return;
    const { error } = await supabaseClient.from('avis').delete().eq('id', a.id);
    if (error) { alert('Échec : ' + error.message); return; }
    listeAvis.splice(idx, 1);
    renderAvis();
};

function fcfa(n) {
    return `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
}

// Format court pour les axes : 12 500 → « 12,5 k ».
function fcfaCourt(n) {
    if (n >= 1e6) return `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
    if (n >= 1e3) return `${(n / 1e3).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`;
    return Math.round(n).toLocaleString('fr-FR');
}

function setText(id, text) {
    const node = document.getElementById(id);
    if (node) node.textContent = text;
}

function forfaitEnCours(u, now) {
    const expire = u.abonnement_expire_le ? new Date(u.abonnement_expire_le) : null;
    return u.role === 'president'
        && ['actif', 'active'].includes(u.abonnement_statut)
        && (!expire || expire > now);
}

// Les 6 derniers mois, du plus ancien au mois en cours.
function derniersMois(now, n = 6) {
    const mois = [];
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        mois.push({
            key: `${d.getFullYear()}-${d.getMonth()}`,
            label: d.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', ''),
            long: d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
        });
    }
    return mois;
}

function cleMois(date) {
    const d = new Date(date);
    return `${d.getFullYear()}-${d.getMonth()}`;
}

// Additionne une valeur par mois sur les 6 derniers mois.
function parMois(rows, dateField, valueFn, mois) {
    const totaux = new Map(mois.map(m => [m.key, 0]));
    for (const r of rows) {
        if (!r[dateField]) continue;
        const k = cleMois(r[dateField]);
        if (totaux.has(k)) totaux.set(k, totaux.get(k) + valueFn(r));
    }
    return mois.map(m => ({ label: m.label, long: m.long, value: totaux.get(m.key) }));
}

// 2 bis. TABLEAU DE BORD : indicateurs et graphiques, uniquement sur données réelles
function renderDashboard({ users, tontines, membres, subs, cotisations, now }) {
    const mois = derniersMois(now);
    const cleCeMois = cleMois(now);
    const moisPrec = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const clePrec = cleMois(moisPrec);

    // Revenus des forfaits
    const revenuMois = subs.filter(s => s.cree_a && cleMois(s.cree_a) === cleCeMois)
        .reduce((t, s) => t + (s.montant || 0), 0);
    const revenuPrec = subs.filter(s => s.cree_a && cleMois(s.cree_a) === clePrec)
        .reduce((t, s) => t + (s.montant || 0), 0);
    const revenuTotal = subs.reduce((t, s) => t + (s.montant || 0), 0);
    setText('stat-revenue', fcfa(revenuMois));
    let sousRevenu = `Total depuis le début : ${fcfa(revenuTotal)}`;
    if (revenuPrec > 0) {
        const evol = Math.round(((revenuMois - revenuPrec) / revenuPrec) * 100);
        sousRevenu = `${evol >= 0 ? '+' : ''}${evol} % par rapport à ${moisPrec.toLocaleDateString('fr-FR', { month: 'long' })}`;
    }
    setText('stat-revenue-sub', sousRevenu);

    // Forfaits actifs
    const presidents = users.filter(u => u.role === 'president');
    const actifs = presidents.filter(u => forfaitEnCours(u, now));
    setText('stat-presidents', actifs.length.toLocaleString('fr-FR'));
    setText('stat-presidents-sub', `sur ${presidents.length} président${presidents.length > 1 ? 's' : ''} inscrit${presidents.length > 1 ? 's' : ''}`);

    // Utilisateurs
    const nouveaux = users.filter(u => u.cree_a && cleMois(u.cree_a) === cleCeMois).length;
    setText('stat-members', users.length.toLocaleString('fr-FR'));
    setText('stat-members-sub', `${nouveaux} nouveau${nouveaux > 1 ? 'x' : ''} ce mois-ci`);

    // Cotisations validées (argent réellement suivi dans l'app)
    const volume = cotisations.reduce((t, c) => t + (c.montant || 0), 0);
    const tontinesActives = tontines.filter(t => t.est_active);
    const nbMembres = tontinesActives.reduce((t, x) => t + (membres.get(x.id) || 0), 0);
    setText('stat-volume', fcfa(volume));
    setText('stat-volume-sub',
        `${tontinesActives.length} tontine${tontinesActives.length > 1 ? 's' : ''} active${tontinesActives.length > 1 ? 's' : ''} · ${nbMembres} membre${nbMembres > 1 ? 's' : ''}`);

    if (typeof ChartsTonti === 'undefined') return;

    const nombre = v => Math.round(v).toLocaleString('fr-FR');
    ChartsTonti.bars(document.getElementById('chart-signups'), {
        data: parMois(users, 'cree_a', () => 1, mois),
        format: nombre,
        headers: ['Mois', 'Inscrits'],
        tableHost: document.getElementById('table-signups'),
        emptyMessage: 'Aucune inscription sur les 6 derniers mois'
    });

    const montant = (v, axe) => axe ? fcfaCourt(v) : fcfa(v);
    ChartsTonti.bars(document.getElementById('chart-revenue'), {
        data: parMois(subs, 'cree_a', s => s.montant || 0, mois),
        format: montant,
        headers: ['Mois', 'Revenus'],
        tableHost: document.getElementById('table-revenue'),
        emptyMessage: 'Aucun forfait encaissé pour le moment'
    });

    ChartsTonti.bars(document.getElementById('chart-cotisations'), {
        data: parMois(cotisations, 'paye_le', c => c.montant || 0, mois),
        format: montant,
        headers: ['Mois', 'Cotisations'],
        tableHost: document.getElementById('table-cotisations'),
        emptyMessage: 'Aucune cotisation validée pour le moment'
    });

    const parForfait = { mboolo: 0, solidaire: 0, tycoon: 0 };
    for (const u of actifs) {
        if (u.abonnement_forfait in parForfait) parForfait[u.abonnement_forfait]++;
    }
    ChartsTonti.hbars(document.getElementById('chart-forfaits'), {
        data: [
            { label: 'Mboolo', value: parForfait.mboolo, note: '1 tontine · 2 500 FCFA/mois' },
            { label: 'Solidaire', value: parForfait.solidaire, note: '2 tontines · 5 000 FCFA/mois' },
            { label: 'Tycoon', value: parForfait.tycoon, note: 'Illimité · 10 000 FCFA/mois' }
        ],
        format: nombre,
        headers: ['Forfait', 'Présidents'],
        tableHost: document.getElementById('table-forfaits'),
        emptyMessage: 'Aucun forfait actif pour le moment'
    });
}


// 3. AFFICHAGE DES TABLEAUX DYNAMIQUES
const LIBELLES_STATUT = { actif: 'Actif', resilie: 'Résilié', expire: 'Expiré', annule: 'Annulé' };
function badgeStatut(sub) {
    const titre = sub.status === 'resilie' ? ` title="Résilié : actif jusqu'au ${esc(sub.expires)}, non renouvelé"` : '';
    return `<span class="badge ${esc(sub.status === 'annule' ? 'expire' : sub.status)}"${titre}>${LIBELLES_STATUT[sub.status] || esc(sub.status)}</span>`;
}

function renderTables() {
    // Derniers abonnements
    const latestSubsBody = document.getElementById("latest-subs-body");
    if (latestSubsBody) {
        if (demoSubscribers.length === 0) {
            latestSubsBody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#94A3B8;">Aucun abonnement souscrit pour le moment</td></tr>`;
        } else {
            latestSubsBody.innerHTML = demoSubscribers.slice(0, 5).map(sub => `
                <tr>
                    <td><strong>${esc(sub.name)}</strong></td>
                    <td>${esc(sub.phone)}</td>
                    <td><span class="badge ${esc(sub.tier)}">${esc(sub.tier).toUpperCase()}</span></td>
                    <td>${esc(fcfa(sub.amount))}</td>
                    <td>${badgeStatut(sub)}</td>
                </tr>
            `).join('');
        }
    }

    // Table Abonnements complète
    const subsTableBody = document.getElementById("subscriptions-table-body");
    if (subsTableBody) {
        if (demoSubscribers.length === 0) {
            subsTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#94A3B8;">Aucun abonnement en base de données</td></tr>`;
        } else {
            subsTableBody.innerHTML = demoSubscribers.map((sub, idx) => `
                <tr>
                    <td><strong>${esc(sub.name)}</strong></td>
                    <td>${esc(sub.phone)}</td>
                    <td><span class="badge ${esc(sub.tier)}">${esc(sub.tier).toUpperCase()}</span></td>
                    <td>${sub.invoice ? `<code class="facture">${esc(sub.invoice)}</code>` : '<span class="muted-dash">—</span>'}</td>
                    <td>${esc(sub.expires)}</td>
                    <td>${badgeStatut(sub)}</td>
                    <td style="white-space:nowrap;">
                        <button class="btn-primary-sm" onclick="prolongSub(${idx})">
                            ${['expire', 'annule'].includes(sub.status) ? 'Réactiver' : 'Prolonger'}
                        </button>
                        <button class="btn-secondary-sm" title="Modifier la date de fin" onclick="modifierFinSub(${idx})"><i class="fa-regular fa-calendar"></i></button>
                        ${['actif', 'resilie'].includes(sub.status)
                            ? `<button class="btn-secondary-sm danger" title="Annuler ce forfait" onclick="annulerSub(${idx})"><i class="fa-solid fa-ban"></i></button>` : ''}
                    </td>
                </tr>
            `).join('');
        }
    }

    // Table Tontines
    const tontinesTableBody = document.getElementById("tontines-table-body");
    if (tontinesTableBody) {
        if (demoTontines.length === 0) {
            tontinesTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#94A3B8;">Aucune tontine créée pour le moment</td></tr>`;
        } else {
            tontinesTableBody.innerHTML = demoTontines.map((t, idx) => `
                <tr>
                    <td><strong>${esc(t.name)}</strong></td>
                    <td>${esc(t.president)}</td>
                    <td>${esc(t.amount)}</td>
                    <td>${esc(t.members)} membre${t.members > 1 ? 's' : ''}</td>
                    <td><strong>${esc(t.pot)}</strong></td>
                    <td><span class="badge ${t.active ? 'active' : 'expire'}">${esc(t.status)}</span></td>
                    <td style="white-space:nowrap;">
                        <button class="btn-secondary-sm" onclick="basculerTontine(${idx})">${t.active ? 'Désactiver' : 'Réactiver'}</button>
                        <button class="btn-secondary-sm danger" title="Supprimer définitivement" onclick="supprimerTontine(${idx})"><i class="fa-solid fa-trash"></i></button>
                    </td>
                </tr>
            `).join('');
        }
    }

    // Table Utilisateurs
    const usersTableBody = document.getElementById("users-table-body");
    if (usersTableBody) {
        if (demoUsers.length === 0) {
            usersTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#94A3B8;">Aucun utilisateur en base de données</td></tr>`;
        } else {
            usersTableBody.innerHTML = demoUsers.map((u, idx) => `
                <tr>
                    <td><strong>${esc(u.name)}</strong></td>
                    <td>${esc(u.phone)}</td>
                    <td><span class="badge ${esc(u.role)}">${esc(u.role).toUpperCase()}</span></td>
                    <td>${esc(u.joined)}</td>
                    <td>${u.role !== 'president'
                        ? '<span class="muted-dash">—</span>'
                        : u.forfaitActif
                            ? `<span class="badge ${esc(u.forfait)}">${esc(u.forfait).toUpperCase()}</span>${u.resilie
                                ? ` <span class="badge resilie" title="Actif jusqu'au ${esc(u.expires)}, non renouvelé">Résilié</span>` : ''}`
                            : '<span class="badge expire">Inactif</span>'}</td>
                    <td>${u.essaiUtilise
                        ? '<span class="badge pending">Utilisé</span>'
                        : '<span class="muted-dash">—</span>'}</td>
                    <td style="white-space:nowrap;">${u.role === 'admin' ? '<span class="muted-dash">—</span>' : `
                        <button class="btn-primary-sm" title="Activer ou prolonger un forfait" onclick="forfaitUtilisateur(${idx})"><i class="fa-solid fa-crown"></i> Forfait</button>
                        <button class="btn-secondary-sm" title="Modifier" onclick="modifierUtilisateur(${idx})"><i class="fa-solid fa-pen"></i></button>
                        <button class="btn-secondary-sm danger" title="Supprimer" onclick="supprimerUtilisateur(${idx})"><i class="fa-solid fa-trash"></i></button>`}
                    </td>
                </tr>
            `).join('');
        }
    }
}


const PRIX_FORFAITS = { mboolo: 2500, solidaire: 5000, tycoon: 10000 };

// Active (ou prolonge) un forfait de 30 jours pour un président, après un
// paiement reçu hors application (espèces). Écrit l'historique dans
// abonnements_saas et met à jour le profil ; autorisé par la RLS pour un admin.
const MOYENS_PAIEMENT = ['airtel_money', 'moov_money', 'especes', 'manuel_admin'];

async function activerAbonnement(phone, tier, moyen = 'manuel_admin') {
    if (!MOYENS_PAIEMENT.includes(moyen)) throw new Error("Moyen de paiement inconnu");
    if (!supabaseClient) throw new Error("Service indisponible");
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error("Numéro invalide (format international attendu : +241…, +33…)");
    if (!PRIX_FORFAITS[tier]) throw new Error("Forfait inconnu");

    const { data: profil, error: pErr } = await supabaseClient
        .from('utilisateurs')
        .select('abonnement_expire_le')
        .eq('telephone', phone)
        .maybeSingle();
    if (pErr) throw pErr;
    if (!profil) throw new Error("Aucun utilisateur avec ce numéro : il doit d'abord se connecter à l'application");

    // Prolongation à partir de l'échéance actuelle si elle est future.
    const base = profil.abonnement_expire_le && new Date(profil.abonnement_expire_le) > new Date()
        ? new Date(profil.abonnement_expire_le)
        : new Date();
    const expire = new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const { error: aErr } = await supabaseClient.from('abonnements_saas').insert({
        telephone_president: phone,
        forfait: tier,
        montant: PRIX_FORFAITS[tier],
        moyen_paiement: moyen,
        statut: 'actif',
        expire_le: expire
    });
    if (aErr) throw aErr;

    const { error: uErr } = await supabaseClient.from('utilisateurs').update({
        role: 'president',
        abonnement_forfait: tier,
        abonnement_statut: 'actif',
        abonnement_expire_le: expire,
        modifie_a: new Date().toISOString()
    }).eq('telephone', phone);
    if (uErr) throw uErr;

    return expire;
}

// ---------- Fenêtre générique de modification ----------
// champs : [{ id, label, type ('text' | 'select' | 'date'), value, options, required }]
function ouvrirEdition({ titre, champs, bouton = 'Enregistrer', danger = false, valider }) {
    const modal = document.getElementById('edit-modal');
    const zone = document.getElementById('edit-fields');
    const erreur = document.getElementById('edit-error');
    const submit = document.getElementById('edit-submit');
    document.getElementById('edit-modal-title').textContent = titre;
    submit.textContent = bouton;
    submit.classList.toggle('danger-plein', danger);
    erreur.textContent = '';
    zone.innerHTML = champs.map(c => {
        if (c.type === 'info') return `<p class="edit-info">${c.html}</p>`;
        const attrs = `id="edit-${c.id}" ${c.required ? 'required' : ''}`;
        const input = c.type === 'select'
            ? `<select ${attrs}>${c.options.map(o => `<option value="${esc(o.value)}" ${o.value === c.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
            : `<input type="${c.type || 'text'}" ${attrs} value="${esc(c.value ?? '')}" ${c.maxlength ? `maxlength="${c.maxlength}"` : ''} autocomplete="off">`;
        return `<div class="form-group"><label for="edit-${c.id}">${esc(c.label)}</label>${input}</div>`;
    }).join('');
    modal.classList.remove('hidden');
    const premier = zone.querySelector('input, select');
    if (premier) premier.focus();

    const form = document.getElementById('edit-form');
    form.onsubmit = async (e) => {
        e.preventDefault();
        const valeurs = {};
        champs.filter(c => c.type !== 'info').forEach(c => { valeurs[c.id] = document.getElementById(`edit-${c.id}`).value.trim(); });
        submit.disabled = true;
        erreur.textContent = '';
        try {
            await valider(valeurs);
            modal.classList.add('hidden');
            fetchLiveSupabaseData();
        } catch (err) {
            erreur.textContent = err.message || String(err);
        } finally {
            submit.disabled = false;
        }
    };
}

function fermerEdition() {
    document.getElementById('edit-modal').classList.add('hidden');
}

const LIBELLES_FORFAIT = { mboolo: 'Mboolo (2 500 FCFA)', solidaire: 'Solidaire (5 000 FCFA)', tycoon: 'Tycoon (10 000 FCFA)' };
const LIBELLES_MOYEN = { especes: 'Espèces / validation manuelle', airtel_money: 'Airtel Money', moov_money: 'Moov Money' };

// ---------- Utilisateurs ----------
window.forfaitUtilisateur = function (idx) {
    const u = demoUsers[idx];
    if (!u) return;
    ouvrirEdition({
        titre: `Forfait de ${u.name}`,
        bouton: 'Activer pour 30 jours',
        champs: [
            { type: 'info', html: `${esc(u.phone)} · ${u.forfaitActif ? `forfait ${esc(u.forfait).toUpperCase()} actif jusqu'au ${esc(u.expires)} : les 30 jours s'ajoutent à cette date.` : 'aucun forfait actif.'}` },
            { id: 'tier', label: 'Forfait', type: 'select', value: u.forfait || 'solidaire',
              options: Object.entries(LIBELLES_FORFAIT).map(([value, label]) => ({ value, label })) },
            { id: 'moyen', label: 'Paiement reçu', type: 'select', value: 'especes',
              options: Object.entries(LIBELLES_MOYEN).map(([value, label]) => ({ value, label })) }
        ],
        valider: async (v) => {
            const expire = await activerAbonnement(u.phone, v.tier, v.moyen);
            alert(`Forfait ${v.tier.toUpperCase()} actif pour ${u.phone} jusqu'au ${new Date(expire).toLocaleDateString('fr-FR')}.`);
        }
    });
};

window.modifierUtilisateur = function (idx) {
    const u = demoUsers[idx];
    if (!u) return;
    ouvrirEdition({
        titre: `Modifier ${u.name}`,
        champs: [
            { type: 'info', html: `Numéro : ${esc(u.phone)} (le numéro se change depuis l'application, Profil &gt; Sécurité du compte).` },
            { id: 'nom', label: 'Nom', value: u.rawName, maxlength: 100, required: true },
            { id: 'role', label: 'Rôle', type: 'select', value: u.role,
              options: [{ value: 'membre', label: 'Membre' }, { value: 'president', label: 'Président' }] }
        ],
        valider: async (v) => {
            if (!v.nom) throw new Error('Le nom ne peut pas être vide.');
            const { error } = await supabaseClient.from('utilisateurs')
                .update({ nom: v.nom, role: v.role, modifie_a: new Date().toISOString() }).eq('id', u.id);
            if (error) throw error;
        }
    });
};

window.supprimerUtilisateur = function (idx) {
    const u = demoUsers[idx];
    if (!u) return;
    ouvrirEdition({
        titre: `Supprimer ${u.name} ?`,
        bouton: 'Supprimer le profil',
        danger: true,
        champs: [
            { type: 'info', html: `Le profil de <strong>${esc(u.name)}</strong> (${esc(u.phone)}) sera effacé. Ses tontines, cotisations et factures restent en base.<br><br>`
                + `Son compte de connexion n'est pas supprimé : s'il se reconnecte, un profil vide sera recréé. Cette action ne peut pas être annulée.` },
            { id: 'confirmation', label: `Tapez SUPPRIMER pour confirmer`, required: true }
        ],
        valider: async (v) => {
            if (v.confirmation !== 'SUPPRIMER') throw new Error('Tapez SUPPRIMER en majuscules pour confirmer.');
            const { error } = await supabaseClient.from('utilisateurs').delete().eq('id', u.id);
            if (error) throw error;
        }
    });
};

// ---------- Abonnements ----------
// Le profil du président garde la date de fin de son dernier forfait : on le
// met à jour quand la ligne modifiée est ce forfait-là.
async function majProfilSiDernier(sub, changements) {
    const { data: profil, error } = await supabaseClient.from('utilisateurs')
        .select('abonnement_expire_le').eq('telephone', sub.phone).maybeSingle();
    if (error) throw error;
    if (!profil || !profil.abonnement_expire_le || !sub.expireIso) return;
    if (new Date(profil.abonnement_expire_le).getTime() !== new Date(sub.expireIso).getTime()) return;
    const { error: uErr } = await supabaseClient.from('utilisateurs')
        .update({ ...changements, modifie_a: new Date().toISOString() }).eq('telephone', sub.phone);
    if (uErr) throw uErr;
}

window.modifierFinSub = function (idx) {
    const sub = demoSubscribers[idx];
    if (!sub) return;
    const actuelle = sub.expireIso ? new Date(sub.expireIso).toISOString().slice(0, 10) : '';
    ouvrirEdition({
        titre: `Date de fin — ${sub.name}`,
        champs: [
            { type: 'info', html: `${esc(sub.phone)} · forfait ${esc(sub.tier).toUpperCase()}${sub.invoice ? ` · facture ${esc(sub.invoice)}` : ''}` },
            { id: 'fin', label: 'Nouvelle date de fin', type: 'date', value: actuelle, required: true }
        ],
        valider: async (v) => {
            if (!v.fin) throw new Error('Choisissez une date.');
            const fin = new Date(`${v.fin}T23:59:59`);
            const enCours = fin > new Date();
            const statut = enCours ? 'actif' : 'expire';
            const { error } = await supabaseClient.from('abonnements_saas')
                .update({ expire_le: fin.toISOString(), statut }).eq('id', sub.id);
            if (error) throw error;
            await majProfilSiDernier(sub, { abonnement_expire_le: fin.toISOString(), abonnement_statut: statut });
        }
    });
};

window.annulerSub = function (idx) {
    const sub = demoSubscribers[idx];
    if (!sub) return;
    ouvrirEdition({
        titre: `Annuler le forfait de ${sub.name} ?`,
        bouton: 'Annuler le forfait',
        danger: true,
        champs: [
            { type: 'info', html: `Le forfait ${esc(sub.tier).toUpperCase()} de ${esc(sub.phone)} s'arrête tout de suite (au lieu du ${esc(sub.expires)}). `
                + `La facture reste dans l'historique. Pour le rendre de nouveau actif : « Réactiver ».` }
        ],
        valider: async () => {
            const maintenant = new Date().toISOString();
            const { error } = await supabaseClient.from('abonnements_saas')
                .update({ statut: 'annule', expire_le: maintenant }).eq('id', sub.id);
            if (error) throw error;
            await majProfilSiDernier(sub, { abonnement_statut: 'expire', abonnement_expire_le: maintenant });
        }
    });
};

// ---------- Tontines ----------
window.basculerTontine = async function (idx) {
    const t = demoTontines[idx];
    if (!t) return;
    const active = !t.active;
    if (!active && !confirm(`Désactiver « ${t.name} » ? Les membres la verront comme terminée. Vous pourrez la réactiver.`)) return;
    const { error } = await supabaseClient.from('tontines').update({ est_active: active }).eq('id', t.id);
    if (error) { alert('Échec : ' + error.message); return; }
    fetchLiveSupabaseData();
};

window.supprimerTontine = function (idx) {
    const t = demoTontines[idx];
    if (!t) return;
    ouvrirEdition({
        titre: `Supprimer « ${t.name} » ?`,
        bouton: 'Supprimer définitivement',
        danger: true,
        champs: [
            { type: 'info', html: `<strong>Tout l'historique de cette tontine sera effacé</strong> : membres, tours, cotisations, preuves de paiement, pénalités et caisse de secours. `
                + `Cette action ne peut pas être annulée et il n'existe aucune sauvegarde.<br><br>Pour simplement l'arrêter, utilisez plutôt « Désactiver ».` },
            { id: 'confirmation', label: `Tapez le nom de la tontine pour confirmer : ${t.name}`, required: true }
        ],
        valider: async (v) => {
            if (v.confirmation !== t.name) throw new Error('Le nom tapé ne correspond pas.');
            const { error } = await supabaseClient.from('tontines').delete().eq('id', t.id);
            if (error) throw error;
        }
    });
};

// PROLONGER / ACTIVER UN ABONNEMENT
window.prolongSub = async function(idx) {
    const sub = demoSubscribers[idx];
    if (!sub) return;
    try {
        const expire = await activerAbonnement(sub.phone, sub.tier);
        alert(`Abonnement de ${sub.phone} prolongé jusqu'au ${new Date(expire).toLocaleDateString('fr-FR')}.`);
        fetchLiveSupabaseData();
    } catch (err) {
        alert("Échec de la prolongation : " + (err.message || err));
    }
};

// 4. NAVIGATION PAR ONGLET ET SIDEBAR RESPONSIVE
function setupNavigation() {
    const menuItems = document.querySelectorAll(".menu-item");
    const tabContents = document.querySelectorAll(".tab-content");
    const pageTitle = document.getElementById("page-title");
    const sidebar = document.getElementById("sidebar");
    const toggleSidebarBtn = document.getElementById("toggle-sidebar-btn");
    const logoutBtn = document.getElementById("btn-logout");

    menuItems.forEach(item => {
        item.addEventListener("click", (e) => {
            e.preventDefault();
            const tabId = item.getAttribute("data-tab");

            menuItems.forEach(m => m.classList.remove("active"));
            tabContents.forEach(c => c.classList.remove("active"));

            item.classList.add("active");
            document.getElementById(`tab-${tabId}`).classList.add("active");

            // Titre de la page
            const titles = {
                overview: "Vue d'ensemble",
                subscriptions: "Gestion des Abonnements SaaS",
                tontines: "Tontines Actives",
                users: "Utilisateurs Inscrits",
                recuperations: "Récupération de comptes",
                avis: "Avis du site"
            };
            pageTitle.innerText = titles[tabId] || "Dashboard Admin";

            // Fermer sidebar sur mobile
            if (window.innerWidth <= 900) {
                sidebar.classList.remove("open");
            }
        });
    });

    if (toggleSidebarBtn) {
        toggleSidebarBtn.addEventListener("click", () => {
            sidebar.classList.toggle("open");
        });
    }

    if (logoutBtn) {
        logoutBtn.addEventListener("click", () => {
            const logoutModal = document.getElementById("logout-confirm-modal");
            if (logoutModal) logoutModal.classList.remove("hidden");
        });
    }

    const closeLogoutBtn = document.getElementById("close-logout-modal-btn");
    const cancelLogoutBtn = document.getElementById("cancel-logout-modal-btn");
    const confirmLogoutBtn = document.getElementById("confirm-logout-btn");
    const logoutModal = document.getElementById("logout-confirm-modal");

    if (closeLogoutBtn) closeLogoutBtn.addEventListener("click", () => logoutModal.classList.add("hidden"));
    if (cancelLogoutBtn) cancelLogoutBtn.addEventListener("click", () => logoutModal.classList.add("hidden"));

    if (confirmLogoutBtn) {
        confirmLogoutBtn.addEventListener("click", async () => {
            if (supabaseClient) {
                try {
                    await supabaseClient.auth.signOut();
                } catch (e) {
                    console.log("Signout error:", e);
                }
            }
            if (logoutModal) logoutModal.classList.add("hidden");
            const loginForm = document.getElementById("login-form");
            if (loginForm) loginForm.reset();
            document.getElementById("dashboard-container").classList.add("hidden");
            document.getElementById("login-container").classList.remove("hidden");
        });
    }
}


// 5. GESTION DES MODALES (ABONNEMENT ET AJOUT ADMIN)
function setupModal() {
    // Modal Abonnement
    const modal = document.getElementById("activate-modal");
    const openBtn = document.getElementById("btn-open-activate-modal");
    const closeBtn = document.getElementById("close-modal-btn");
    const cancelBtn = document.getElementById("cancel-modal-btn");
    const form = document.getElementById("activate-sub-form");

    if (openBtn) openBtn.addEventListener("click", () => modal.classList.remove("hidden"));
    if (closeBtn) closeBtn.addEventListener("click", () => modal.classList.add("hidden"));
    if (cancelBtn) cancelBtn.addEventListener("click", () => modal.classList.add("hidden"));

    if (form) {
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const phone = document.getElementById("sub-phone").value.replace(/\s/g, '');
            const tier = document.getElementById("sub-tier").value;

            try {
                const moyen = document.getElementById("sub-method").value;
                const expire = await activerAbonnement(phone, tier, moyen);
                modal.classList.add("hidden");
                alert(`Abonnement ${tier.toUpperCase()} activé pour ${phone} jusqu'au ${new Date(expire).toLocaleDateString('fr-FR')}.`);
                form.reset();
                fetchLiveSupabaseData();
            } catch (err) {
                alert("Échec de l'activation : " + (err.message || err));
            }
        });
    }

    // Fenêtre de modification
    document.querySelectorAll('#edit-modal [data-fermer]').forEach(b => b.addEventListener('click', fermerEdition));

    // Modal Nouvel Admin
    const adminModal = document.getElementById("add-admin-modal");
    const openAdminBtn = document.getElementById("btn-open-admin-modal");
    const closeAdminBtn = document.getElementById("close-admin-modal-btn");
    const cancelAdminBtn = document.getElementById("cancel-admin-modal-btn");
    const adminForm = document.getElementById("add-admin-form");

    if (openAdminBtn) openAdminBtn.addEventListener("click", () => adminModal.classList.remove("hidden"));
    if (closeAdminBtn) closeAdminBtn.addEventListener("click", () => adminModal.classList.add("hidden"));
    if (cancelAdminBtn) cancelAdminBtn.addEventListener("click", () => adminModal.classList.add("hidden"));

    if (adminForm) {
        adminForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const name = document.getElementById("admin-new-name").value;
            const email = document.getElementById("admin-new-email").value;
            const phone = document.getElementById("admin-new-phone").value;

            if (!supabaseClient) {
                alert("Service indisponible.");
                return;
            }

            // Création côté serveur (Edge Function creer-admin) : vérifie que
            // l'appelant est admin et ne déconnecte pas la session en cours.
            const { data, error } = await supabaseClient.functions.invoke('creer-admin', {
                body: { nom: name, email: email, telephone: phone }
            });
            let message = data && data.error;
            if (error && error.context && typeof error.context.json === 'function') {
                try { message = (await error.context.json()).error; } catch (_) { /* ignoré */ }
            }
            if (error || !data || !data.success) {
                alert("Échec de la création : " + (message || "erreur inconnue"));
                return;
            }

            adminModal.classList.add("hidden");
            alert(`Administrateur ${name} (${email}) créé avec succès !`);
            adminForm.reset();
            fetchLiveSupabaseData();
        });
    }
}
