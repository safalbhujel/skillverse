/**
 * Skillverse Application Core
 * Full-Stack Client connecting to PHP REST API & MySQL (XAMPP)
 */

const byId = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// A local typographic placeholder. A student's uploaded photo takes precedence.
function avatarFor(photo, name) {
  if (photo) return photo;
  const first = (name || '').trim().split(/\s+/)[0];
  const letter = (Array.from(first)[0] || '?').toLocaleUpperCase();
  const colors = ['#215649', '#844939', '#415684', '#795321', '#714667', '#24616d', '#4b5d29'];
  const color = colors[Array.from(first).reduce((n, ch) => n + ch.codePointAt(0), first.length) % colors.length];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">' +
    '<rect width="80" height="80" fill="' + color + '"/>' +
    '<text x="40" y="55" font-family="Arial,sans-serif" font-weight="600" font-size="42" text-anchor="middle" fill="white">' +
    escapeHtml(letter) + '</text></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

class SkillverseApp {
  constructor() {
    this.currentView = 'login';
    this.currentCategoryFilter = 'All';
    this.currentRequestsTab = 'pending';
    this.searchQuery = '';
    this.currentUser = null;
    this.isLoggedIn = false;
    this.activeChatPartner = '';
    this.activeChatPartnerId = 0;
    this.chatPanel = 'closed';

    // Real-time polling handles
    this.chatPollingInterval = null;
    this.notifPollingInterval = null;
    this.lastChatMessageId = 0;

    this.initElements();
    document.addEventListener('error', event => {
      const img = event.target;
      if (img.id === 'cover-preview' || !(img instanceof HTMLImageElement) || img.src.startsWith('data:')) return;
      if (img.classList.contains('skill-card-img')) {
        if (!img.src.endsWith('campus-exchange.webp')) img.src = 'assets/campus-exchange.webp';
      } else if (img.matches('[class*="avatar"], .chat-list-item img')) {
        img.src = avatarFor(null, img.alt);
      }
    }, true);
    this.bindEvents();
    this.initRouter();
    this.checkAuth();
  }

  /* ==========================================================================
     BACKEND API COMMUNICATION HELPER
     ========================================================================== */
  async api(endpoint, options = {}) {
    const defaultHeaders = {
      'X-Skillverse-Request': '1',
      'Accept': 'application/json'
    };

    if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
      defaultHeaders['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }

    if (this.currentUser) defaultHeaders['X-Skillverse-User'] = String(this.currentUser.id);
    const config = {
      credentials: 'same-origin',
      headers: defaultHeaders,
      ...options
    };

    const session = this.session;
    const response = await fetch(endpoint, config);
    const data = await response.json().catch(() => null);
    if (session !== this.session) throw new Error('Session changed.');
    if (!data) throw new Error('Start Skillverse with PHP and MySQL to access your account.');
    if (response.status === 401 && this.isLoggedIn) {
      this.endSession();
      byId('auth-error').textContent = data.error;
    }
    if (!response.ok || data.success === false) {
      throw new Error(data.error || 'Unable to complete this request.');
    }
    return data;
  }

  /* ==========================================================================
     AUTHENTICATION & SESSION
     ========================================================================== */
  async checkAuth() {
    try {
      const res = await this.api('api/auth.php');
      if (res.isLoggedIn && res.user) this.startSession(res.user, location.hash.slice(1));
      else if (location.hash === '#guest') this.navigate('guest', false);
    } catch (err) {
      console.warn(err.message);
    }
  }

  startSession(user, route = 'dashboard') {
    this.session = Symbol();
    this.stopPolling();
    this.closeChat();
    for (const id of ['dashboard-trending-grid', 'browse-skills-grid', 'requests-cards-grid', 'recent-exchanges-grid', 'toast-container']) {
      byId(id).replaceChildren();
    }
    this.currentUser = user;
    this.renderProfile();
    byId('dashboard-welcome-heading').textContent = 'Welcome back, ' + user.full_name.split(' ')[0];
    this.isLoggedIn = true;
    this.renderNavbarUser();
    this.resetSearch();
    this.renderNotifications([], 0, 0);
    this.fetchNotifications();
    this.navigate(route, true, true);
    this.startPolling();
    byId('auth-form').reset();
    byId('form-share-skill').reset();
    this.setAuthMode('login');
  }

  async authenticate(action, body) {
    if (this.authPending) return;
    this.authPending = true;
    byId('auth-error').textContent = '';
    byId('btn-auth-submit').disabled = true;
    try {
      const result = await this.api('api/auth.php?action=' + action, { method: 'POST', body });
      this.startSession(result.user);
    } catch (err) {
      if (this.isLoggedIn) this.showToast(err.message, 'info');
      else byId('auth-error').textContent = err.message;
    } finally {
      this.authPending = false;
      byId('btn-auth-submit').disabled = false;
    }
  }

  async logout() {
    try {
      await this.api('api/auth.php?action=logout', { method: 'POST' });
      this.endSession();
    } catch (err) {
      this.showToast('Could not log out. Please try again.', 'info');
    }
  }

  endSession() {
    this.session = Symbol();
    this.stopPolling();
    this.closeChat();
    this.isLoggedIn = false;
    this.currentUser = null;
    byId('toast-container').replaceChildren();
    this.navigate('login', true, true);
    location.reload();
  }

  /* ==========================================================================
     ELEMENT BINDINGS & ROUTING
     ========================================================================== */
  initElements() {
    // Views
    this.views = {
      login: document.getElementById('view-login'),
      dashboard: document.getElementById('view-dashboard'),
      browse: document.getElementById('view-browse'),
      requests: document.getElementById('view-requests'),
      profile: document.getElementById('view-profile')
    };

    // Nav elements
    this.globalNavbar = document.getElementById('global-navbar');
    this.navCenterLinks = document.getElementById('nav-center-links');
    this.navRightActions = document.getElementById('nav-right-actions');
    this.navSearchContainer = document.getElementById('nav-search-container');
    this.navSearchInput = document.getElementById('nav-search-input');
    this.navUserAvatar = document.getElementById('nav-user-avatar');
    this.userDropdownMenu = document.getElementById('user-dropdown-menu');
    this.notificationsPopover = document.getElementById('notifications-popover');
    this.chatDrawer = byId('chatBox');
    this.notifBadgeCount = document.getElementById('notif-badge-count');
    this.pendingReqsCount = document.getElementById('pending-reqs-count');

    // Modals
    this.modalShareSkill = document.getElementById('modal-share-skill');
    this.modalConnect = document.getElementById('modal-connect');
    this.modalEditProfile = document.getElementById('modal-edit-profile');
    this.modalAddSkill = document.getElementById('modal-add-skill');
    this.modalEditSkill = document.getElementById('modal-edit-skill');
    this.modalEditTag = document.getElementById('modal-edit-tag');
    this.modalSchedule = document.getElementById('modal-schedule');
    this.modalUserProfile = document.getElementById('modal-user-profile');
  }

  bindEvents() {
    byId('chat-search').oninput = () => this.filterChatUsers();
    byId('toggle-password').onclick = () => {
      const input = byId('auth-input-password');
      input.type = input.type === 'password' ? 'text' : 'password';
      byId('toggle-password').textContent = input.type === 'password' ? 'Show' : 'Hide';
      byId('toggle-password').ariaLabel = input.type === 'password' ? 'Show password' : 'Hide password';
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.isLoggedIn) {
        this.fetchNotifications();
        if (this.chatPanel === 'list') this.loadChatUsers();
        else if (this.chatPollingInterval) this.pollChatMessages();
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.modal-overlay.open')) this.closeModals();
      else {
        this.notificationsPopover.classList.remove('open');
        this.userDropdownMenu.classList.remove('open');
        this.closeChat();
      }
    });
    this.bindProfileEdits();
    byId('avatar-upload-wrapper').onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        byId('avatar-file-input').click();
      }
    };
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.onclick = event => { if (event.target === overlay) this.closeModals(); };
      overlay.onkeydown = event => {
        if (event.key !== 'Tab') return;
        const controls = [...overlay.querySelectorAll('button, input, textarea, select, a')].filter(el => el.offsetWidth && !el.disabled);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && event.target === first || !event.shiftKey && event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      };
    });

    // Window scroll navbar effect
    window.addEventListener('scroll', () => {
      if (window.scrollY > 20) {
        this.globalNavbar.classList.add('scrolled');
      } else {
        this.globalNavbar.classList.remove('scrolled');
      }
    });

    // Close popovers when clicking outside
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#btn-toggle-user-dropdown') && !e.target.closest('#user-dropdown-menu')) {
        this.userDropdownMenu.classList.remove('open');
      }
      if (!e.target.closest('#btn-toggle-notifs') && !e.target.closest('#notifications-popover')) {
        this.notificationsPopover.classList.remove('open');
      }
    });

    // Nav Toggle User Dropdown
    document.getElementById('btn-toggle-user-dropdown').addEventListener('click', (e) => {
      e.stopPropagation();
      this.userDropdownMenu.classList.toggle('open');
      this.notificationsPopover.classList.remove('open');
    });

    // Nav Toggle Notifications — delegates to toggleNotificationDropdown()
    document.getElementById('btn-toggle-notifs').addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleNotificationDropdown();
    });

    // Nav Toggle Chat — always use an arrow function so `this` stays the app
    const chatBtn = byId('chatBtn');
    if (chatBtn) {
      chatBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.notificationsPopover.classList.remove('open');
        this.userDropdownMenu.classList.remove('open');
        this.toggleChat();
      });
    }

    const chatCloseBtn = document.getElementById('btnChatClose');
    if (chatCloseBtn) {
      chatCloseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.closeChat();
      });
    }

    const chatBackBtn = document.getElementById('btnChatBack');
    if (chatBackBtn) {
      chatBackBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.showChatList();
      });
    }

    // Mark all notifications read
    document.getElementById('btn-mark-all-read').addEventListener('click', async () => {
      try {
        await this.api('api/notifications.php', { method: 'POST', body: { all: true } });
        this.fetchNotifications();
        this.showToast('All notifications marked as read', 'info');
      } catch (err) {
        console.error(err);
      }
    });

    document.querySelectorAll('[data-close-modal]').forEach(button => button.onclick = () => this.closeModals());
    byId('continue-guest').onclick = () => {
      byId('auth-form').reset();
      this.navigate('guest');
    };
    byId('guest-login').onclick = () => this.showAuth('login');
    byId('guest-signup').onclick = byId('guest-share').onclick = () => this.showAuth('signup');

    // Open Share Skill Modal
    document.getElementById('btn-open-share-modal').addEventListener('click', () => {
      this.openModal(this.modalShareSkill);
    });

    const share = byId('form-share-skill');
    const cover = byId('share-skill-image');
    const preview = byId('cover-preview');
    const publish = byId('btn-submit-share-skill');
    const clearPreview = () => {
      if (preview.src) URL.revokeObjectURL(preview.src);
      preview.removeAttribute('src');
      preview.hidden = true;
      byId('cover-error').textContent = '';
    };
    share.addEventListener('reset', clearPreview);
    cover.addEventListener('change', () => {
      clearPreview();
      const file = cover.files[0];
      if (!file) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        cover.value = '';
        byId('cover-error').textContent = 'Choose a JPG, PNG or WebP image up to 5 MB.';
        return;
      }
      preview.src = URL.createObjectURL(file);
      preview.hidden = false;
    });
    preview.onerror = () => {
      clearPreview();
      cover.value = '';
      byId('cover-error').textContent = 'This image cannot be displayed. Choose another file.';
    };

    share.addEventListener('submit', async event => {
      event.preventDefault();
      if (publish.disabled || !share.reportValidity()) return;
      publish.disabled = true;
      publish.textContent = 'Publishing…';
      try {
        const res = await this.api('api/skills.php', { method: 'POST', body: new FormData(share) });
        this.closeModals();
        this.showToast('Skill published.', 'success');
        this.resetSearch();
        share.reset();
        this.currentUser = res.profile;
        this.navigate('browse');
      } catch (err) {
        this.showToast(err.message || 'Failed to publish skill.', 'info');
      } finally {
        publish.disabled = false;
        publish.textContent = 'Publish Skill';
      }
    });

    // Connect / Request Exchange Form Submission
    document.getElementById('form-connect-request').addEventListener('submit', async (e) => {
      e.preventDefault();
      const targetSkill = document.getElementById('connect-target-skill').value;
      const instructor = document.getElementById('connect-target-instructor').value;
      const offeredSkill = document.getElementById('connect-offered-skill').value;
      const message = document.getElementById('connect-message-input').value.trim();

      try {
        const res = await this.api('api/requests.php', {
          method: 'POST',
          body: {
            target_skill: targetSkill,
            receiver_id: this.connectReceiverId,
            instructor: instructor,
            offered_skill: offeredSkill,
            message: message
          }
        });

        this.closeModals();
        this.showToast(res.message || `Request sent to ${instructor}!`, 'success');
        document.getElementById('form-connect-request').reset();
        this.fetchNotifications();
      } catch (err) {
        this.showToast(err.message || 'Failed to send request.', 'info');
      }
    });

    // Edit Profile Modal Open & Save
    document.getElementById('btn-open-edit-profile').addEventListener('click', () => {
      if (this.currentUser) {
        document.getElementById('edit-profile-name').value = this.currentUser.full_name || '';
        document.getElementById('edit-profile-tagline').value = this.currentUser.tagline || '';
        document.getElementById('edit-profile-bio').value = this.currentUser.bio || '';
        const phoneInput = document.getElementById('edit-profile-phone');
        if (phoneInput) phoneInput.value = this.currentUser.phone || '';
        const fbInput = document.getElementById('edit-profile-facebook');
        if (fbInput) fbInput.value = this.currentUser.facebook_url || '';

        // Sync avatar preview to current user photo
        const prevImg = document.getElementById('edit-avatar-preview');
        prevImg.src = avatarFor(this.currentUser.avatar, this.currentUser.full_name);
        prevImg.alt = this.currentUser.full_name;
      }
      this.openModal(this.modalEditProfile);
    });

    document.getElementById('form-edit-profile').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('edit-profile-name').value.trim();
      const tagline = document.getElementById('edit-profile-tagline').value.trim();
      const bio = document.getElementById('edit-profile-bio').value.trim();
      const phone = document.getElementById('edit-profile-phone') ? document.getElementById('edit-profile-phone').value.trim() : '';
      const facebook_url = document.getElementById('edit-profile-facebook') ? document.getElementById('edit-profile-facebook').value.trim() : '';

      try {
        const res = await this.api('api/profile.php?action=update', {
          method: 'POST',
          body: { name, tagline, bio, phone, facebook_url }
        });

        if (res.success && res.profile) {
          this.currentUser = res.profile;
        }

        this.closeModals();
        this.renderProfile();
        this.renderNavbarUser();
        this.showToast('Profile updated.', 'success');
      } catch (err) {
        this.showToast(err.message || 'Failed to update profile.', 'info');
      }
    });

    // --- Avatar Upload Wiring ---
    // 1. Hero page: clicking the avatar wrapper opens the hidden file input
    document.getElementById('avatar-upload-wrapper').addEventListener('click', () => {
      document.getElementById('avatar-file-input').click();
    });
    document.getElementById('avatar-file-input').addEventListener('change', (e) => {
      if (e.target.files[0]) this.uploadAvatar(e.target.files[0]);
    });

    // 2. Modal: "Choose Photo" button opens the modal's hidden file input
    document.getElementById('btn-trigger-avatar-upload').addEventListener('click', () => {
      document.getElementById('modal-avatar-file-input').click();
    });
    document.getElementById('modal-avatar-file-input').addEventListener('change', (e) => {
      if (e.target.files[0]) this.uploadAvatar(e.target.files[0], true);
    });

    // Add Skill Modal Form (Teach or Learn)
    document.getElementById('form-add-skill').addEventListener('submit', async (e) => {
      e.preventDefault();
      const skillName = document.getElementById('add-skill-input').value.trim();
      const type = document.getElementById('add-skill-type').value;

      if (!skillName) return;

      try {
        const res = await this.api('api/profile.php?action=add_tag', {
          method: 'POST',
          body: { skill_name: skillName, type: type }
        });

        if (res.success && res.profile) {
          this.currentUser = res.profile;
        }

        this.closeModals();
        this.renderProfile();
        this.showToast(`Added "${skillName}" to your profile!`, 'success');
        document.getElementById('form-add-skill').reset();
      } catch (err) {
        this.showToast(err.message || 'Failed to add skill.', 'info');
      }
    });

    // Schedule Session Form
    document.getElementById('form-schedule').addEventListener('submit', async (e) => {
      e.preventDefault();
      const reqId = document.getElementById('schedule-req-id').value;
      const dateVal = document.getElementById('schedule-date').value;
      const platform = document.getElementById('schedule-platform').value;
      const notes = document.getElementById('schedule-notes').value.trim();

      try {
        const res = await this.api('api/requests.php?action=update_status', {
          method: 'POST',
          body: {
            id: reqId,
            status: 'accepted',
            scheduled_date: dateVal,
            scheduled_platform: platform,
            scheduled_notes: notes
          }
        });

        this.closeModals();
        this.showToast(res.message || 'Session confirmed & saved to database!', 'success');
        this.fetchRequests();

      } catch (err) {
        this.showToast(err.message || 'Failed to schedule session.', 'info');
      }
    });

    // Chat Send Form — AJAX, no page reload
    const chatForm = document.getElementById('chat-send-form');
    if (chatForm) {
      chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        this.sendChatMessage();
      });
    }

    // Auth Switcher Buttons (Log In / Sign Up)
    document.getElementById('btn-auth-mode-login').addEventListener('click', () => {
      this.setAuthMode('login');
    });

    document.getElementById('btn-auth-mode-signup').addEventListener('click', () => {
      this.setAuthMode('signup');
    });

    // Auth Form Submission
    document.getElementById('auth-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const isSignup = document.getElementById('btn-auth-mode-signup').classList.contains('active');
      const email = document.getElementById('auth-input-email').value.trim();
      const password = document.getElementById('auth-input-password').value;
      const fullName = document.getElementById('auth-input-name').value.trim();
      const uni = document.getElementById('auth-input-uni').value.trim();

      if (isSignup) {
        this.authenticate('signup', { full_name: fullName, email, password, university: uni });
      } else {
        this.authenticate('login', { email, password });
      }
    });

    // Logout Button
    document.getElementById('btn-logout').addEventListener('click', () => {
      this.logout();
    });

    // Dashboard Search Input -> Instant Navigation to Browse
    const dashSearch = document.getElementById('dashboard-search-input');
    byId('dashboard-search').addEventListener('submit', e => {
      e.preventDefault();
      const query = dashSearch.value.trim();
      this.resetSearch();
      this.navSearchInput.value = this.searchQuery = query;
      this.navigate('browse');
    });

    this.navSearchInput.addEventListener('input', e => {
      this.searchQuery = e.target.value.trim();
      clearTimeout(this.searchTimer);
      this.searchController?.abort();
      this.searchTimer = setTimeout(() => this.fetchSkills(), 240);
    });

    // Category Filter Pills on Browse Page
    const catContainer = document.getElementById('category-filter-list');
    catContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('.category-pill');
      if (!btn) return;
      catContainer.querySelectorAll('.category-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      this.currentCategoryFilter = btn.dataset.category;
      this.fetchSkills();
    });

    byId('btn-toggle-filters-menu').onclick = () => {
      this.resetSearch();
      this.fetchSkills();
    };

    // Requests Filter Tabs
    const reqTabContainer = document.getElementById('requests-tab-filter');
    reqTabContainer.addEventListener('click', (e) => {
      const btn = e.target.closest('.req-filter-pill');
      if (!btn) return;
      reqTabContainer.querySelectorAll('.req-filter-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      this.currentRequestsTab = btn.dataset.tab;
      this.fetchRequests();
    });

  }

  resetSearch() {
    clearTimeout(this.searchTimer);
    this.searchController?.abort();
    this.currentCategoryFilter = 'All';
    this.navSearchInput.value = byId('dashboard-search-input').value = this.searchQuery = '';
    document.querySelectorAll('.category-pill').forEach(btn => btn.classList.toggle('active', btn.dataset.category === 'All'));
  }

  initRouter() {
    window.addEventListener('hashchange', () => this.navigate(location.hash.slice(1), false));
  }

  navigate(viewName, updateHash = true, replace = false) {
    if (!this.isLoggedIn) {
      if (this.isGuest && ['browse', 'dashboard'].includes(viewName)) viewName = 'guest';
      if (viewName !== 'guest') viewName = 'login';
    }
    else if (!Object.hasOwn(this.views, viewName) || viewName === 'login') viewName = 'dashboard';
    if ((updateHash || location.hash) && location.hash !== '#' + viewName) {
      history[replace || !updateHash ? 'replaceState' : 'pushState'](null, '', '#' + viewName);
    }
    clearTimeout(this.searchTimer);
    this.userDropdownMenu.classList.remove('open');
    this.notificationsPopover.classList.remove('open');
    this.closeModals();
    this.isGuest = viewName === 'guest';
    document.body.classList.toggle('guest', this.isGuest);
    document.body.classList.toggle('signed-out', viewName === 'login');
    if (this.isGuest) viewName = 'browse';
    this.currentView = viewName;

    // Switch active view container
    Object.keys(this.views).forEach(key => {
      if (this.views[key]) {
        if (key === viewName) {
          this.views[key].classList.add('active');
        } else {
          this.views[key].classList.remove('active');
        }
      }
    });

    // Update Navigation links active indicator
    const links = document.querySelectorAll('.nav-link');
    links.forEach(l => {
      if (l.dataset.view === viewName || (viewName === 'dashboard' && l.dataset.view === 'dashboard')) {
        l.classList.add('active');
      } else {
        l.classList.remove('active');
      }
    });

    this.navSearchContainer.classList.toggle('visible', viewName === 'browse');
    window.scrollTo({ top: 0, behavior: 'instant' });
    this.refreshView();
  }

  refreshView() {
    const viewName = this.currentView;
    if (viewName === 'browse') this.fetchSkills();
    if (viewName === 'requests') this.fetchRequests();
    if (viewName === 'profile') this.fetchProfile();
    if (viewName === 'dashboard') this.fetchDashboard();
  }

  /* ==========================================================================
     AUTH MODE SWITCHER
     ========================================================================== */
  showAuth(mode) {
    this.navigate('login');
    this.setAuthMode(mode);
    byId(mode === 'signup' ? 'auth-input-name' : 'auth-input-email').focus();
  }

  setAuthMode(mode) {
    const btnLogin = document.getElementById('btn-auth-mode-login');
    const btnSignup = document.getElementById('btn-auth-mode-signup');
    const title = document.getElementById('auth-main-title');
    const subtitle = document.getElementById('auth-main-subtitle');
    const nameGroup = document.getElementById('group-signup-name');
    const uniGroup = document.getElementById('group-signup-uni');
    const submitText = document.getElementById('btn-auth-text');

    const signup = mode === 'signup';
    btnLogin.classList.toggle('active', !signup);
    btnSignup.classList.toggle('active', signup);
    btnLogin.setAttribute('aria-pressed', !signup);
    btnSignup.setAttribute('aria-pressed', signup);
    title.textContent = signup ? 'Create an account' : 'Welcome back';
    subtitle.textContent = signup ? 'Join your campus skill exchange.' : 'Log in to continue your learning journey.';
    nameGroup.style.display = uniGroup.style.display = signup ? 'block' : 'none';
    byId('auth-input-name').required = byId('auth-input-uni').required = signup;
    const password = byId('auth-input-password');
    password.autocomplete = signup ? 'new-password' : 'current-password';
    password.minLength = signup ? 8 : 1;
    password.placeholder = signup ? 'At least 8 characters' : 'Enter your password';
    password.type = 'password';
    byId('toggle-password').textContent = 'Show';
    byId('toggle-password').ariaLabel = 'Show password';
    byId('auth-error').textContent = '';
    submitText.textContent = signup ? 'Create account' : 'Log in';
  }

  renderNavbarUser() {
    if (!this.currentUser) return;
    const u = this.currentUser;
    const nameEl = document.getElementById('dropdown-user-name');
    const emailEl = document.getElementById('dropdown-user-email');
    const navAvatar = document.getElementById('nav-user-avatar');

    if (nameEl) nameEl.textContent = u.full_name || u.name;
    if (emailEl) emailEl.textContent = u.email;
    navAvatar.src = avatarFor(u.avatar, u.full_name);
    navAvatar.alt = u.full_name;
  }

  async fetchNotifications() {
    if (!this.isLoggedIn) return;
    try {
      const res = await this.api('api/notifications.php');
      if (res && res.notifications) {
        this.renderNotifications(res.notifications, res.unreadCount, res.unreadMessages);
      }
    } catch (err) {
      console.warn('Notifications fetch error:', err);
    }
  }

  renderNotifications(notifications, unreadCount, unreadMessages) {
    const list = document.getElementById('notif-items-list');
    if (!list) return;

    list.innerHTML = '';
    if (this.notifBadgeCount) {
      this.notifBadgeCount.textContent = unreadCount;
      this.notifBadgeCount.style.display = unreadCount > 0 ? 'inline-block' : 'none';
    }
    const chatBadge = document.getElementById('chat-badge-count');
    if (chatBadge) {
      chatBadge.textContent = unreadMessages;
      chatBadge.style.display = unreadMessages > 0 ? 'inline-block' : 'none';
    }

    if (!notifications || notifications.length === 0) {
      list.innerHTML = '<div style="padding: 1.5rem; text-align: center; color: var(--text-muted); font-size: 0.86rem;">No new notifications</div>';
      return;
    }

    notifications.forEach(n => {
      const item = document.createElement('button');
      item.className = `notif-item ${n.unread ? 'unread' : ''}`;
      item.innerHTML = `
        <div>
          <div class="notif-text">${escapeHtml(n.text)}</div>
          <div class="notif-time">${escapeHtml(n.time)}</div>
        </div>
      `;
      item.addEventListener('click', async () => {
        try {
          await this.api('api/notifications.php', { method: 'POST', body: { id: n.id } });
          this.fetchNotifications();
        } catch (e) { }
      });
      list.appendChild(item);
    });
  }

  async fetchDashboard() {
    if (!this.isLoggedIn) return;
    try {
      const res = await this.api('api/dashboard.php');
      if (res) {
        if (res.user) {
          this.currentUser = res.user;
          this.renderNavbarUser();
        }

        const greeting = document.getElementById('dashboard-welcome-heading');
        if (greeting && this.currentUser) {
          const firstName = (this.currentUser.full_name || this.currentUser.name || 'Student').split(' ')[0];
          greeting.textContent = `Welcome back, ${firstName}`;
        }

        // Quick Stats Update
        const statPending = document.getElementById('dash-stat-pending');
        const statSkills = document.getElementById('dash-stat-skills');
        const statExchanges = document.getElementById('dash-stat-exchanges');

        statSkills.textContent = res.skillCount;
        if (statPending) statPending.textContent = res.pendingRequestsCount ?? 0;
        if (statExchanges) statExchanges.textContent = this.currentUser?.exchanges_count ?? 0;

        // Render Trending Skills from DB
        this.renderDashboardTrending(res.trending || []);
      }
    } catch (err) {
      console.warn('Dashboard fetch error:', err);
    }
  }

  renderDashboardTrending(skills) {
    this.renderCards(byId('dashboard-trending-grid'), skills, true);
  }

  async fetchSkills() {
    if (!this.isLoggedIn && !this.isGuest) return;
    clearTimeout(this.searchTimer);
    this.searchController?.abort();
    this.searchController = new AbortController();
    const params = new URLSearchParams({ category: this.currentCategoryFilter, q: this.searchQuery });
    if (this.isGuest) params.set('public', '1');
    const grid = byId('browse-skills-grid');
    try {
      const result = await this.api('api/skills.php?' + params, { signal: this.searchController.signal });
      this.renderCards(grid, result.skills);
    } catch (err) {
      if (err.name !== 'AbortError') grid.textContent = 'Could not load skills. Please try again.';
    }
  }

  renderCards(grid, skills, trending = false) {
    grid.replaceChildren();
    if (!skills.length) {
      grid.textContent = trending ? 'No trending skills yet.' : 'No skills found. Try a different search or clear the filters.';
      return;
    }
    for (const skill of skills) {
      const card = document.createElement('article');
      const mine = this.isLoggedIn && Number(skill.user_id) === Number(this.currentUser.id);
      card.className = trending ? 'trending-card' : 'skill-card';
      card.innerHTML = `
        <div class="skill-card-img-wrap">
          <span class="skill-card-tag"></span>
          <img class="skill-card-img" loading="lazy" alt="">
        </div>
        <div class="skill-card-body">
          <div>
            <h3 class="skill-card-title"></h3>
            <p class="skill-card-desc"></p>
          </div>
          <div class="skill-card-footer">
            <button class="instructor-info">
              <img class="instructor-avatar" alt="" loading="lazy">
              <span class="instructor-name"></span>
            </button>
          </div>
          <div class="skill-actions">
            <button class="btn-card-message">Message</button>
            <button class="btn-card-connect"></button>
          </div>
        </div>`;
      const part = selector => card.querySelector('.' + selector);
      part('skill-card-tag').textContent = trending ? skill.category : skill.category + ' · ' + skill.masteryLevel;
      part('skill-card-img').src = skill.image.replace(/^assets\/(\w+)\.jpg$/, 'assets/$1.webp');
      part('skill-card-title').textContent = skill.title;
      part('skill-card-desc').textContent = skill.description;
      if (this.isGuest) {
        part('skill-card-footer').remove();
      } else {
        part('instructor-avatar').src = avatarFor(skill.avatar, skill.instructor);
        part('instructor-name').textContent = skill.instructor;
        if (mine) part('btn-card-message').remove();
        else part('btn-card-message').setAttribute('aria-label', 'Message ' + skill.instructor);
      }
      part('btn-card-connect').textContent = mine ? 'Edit' : 'Connect';
      card.onclick = event => {
        if (!this.isLoggedIn) {
          if (event.target.closest('button')) this.showAuth('signup');
          return;
        }
        if (event.target.closest('.btn-card-message')) {
          return this.openChatWith(skill.user_id, skill.instructor, skill.avatar);
        }
        if (!event.target.closest('.btn-card-connect')) return this.openUserProfileModal(skill);
        if (mine) {
          if (String(skill.id).startsWith('tag_')) this.editTag(skill.title, 'teach');
          else this.editListing(skill);
        } else {
          this.openConnectModal(skill.title, skill.category, skill.instructor, skill.user_id);
        }
      };
      grid.appendChild(card);
    }
  }

  async fetchRequests() {
    if (!this.isLoggedIn) return;
    try {
      const res = await this.api(`api/requests.php?tab=${this.currentRequestsTab}`);
      if (res) {
        if (res.counts) {
          const tabAll = document.getElementById('count-tab-all');
          const tabPending = document.getElementById('pending-reqs-count');
          const tabAccepted = document.getElementById('count-tab-accepted');
          const tabDeclined = document.getElementById('count-tab-declined');

          if (tabAll) tabAll.textContent = res.counts.total;
          if (tabPending) tabPending.textContent = res.counts.pending;
          if (tabAccepted) tabAccepted.textContent = res.counts.accepted;
          if (tabDeclined) tabDeclined.textContent = res.counts.declined;
        }

        this.renderRequests(res.requests || []);
      }
    } catch (err) {
      console.warn('Requests fetch error:', err);
    }
  }

  renderRequests(list) {
    const grid = document.getElementById('requests-cards-grid');
    if (!grid) return;

    grid.innerHTML = '';

    if (!list || list.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-state-title">No ${this.currentRequestsTab} requests</h3>
          <p class="empty-state-desc">You're all caught up! Browse new skills or share another topic you can teach to receive requests.</p>
        </div>
      `;
      return;
    }

    list.forEach(req => {
      const card = document.createElement('div');
      card.className = 'request-card';

      card.innerHTML = `
        <div>
          <div class="request-user-row">
            <div class="request-user-meta">
              <img src="${escapeHtml(avatarFor(req.avatar, req.name))}" alt="" class="request-avatar" />
              <div class="request-user-details">
                <span class="request-user-name">${escapeHtml(req.name)}</span>
                <span class="request-user-school">${escapeHtml(req.school)}</span>
              </div>
            </div>
            <span class="request-time-pill">${escapeHtml(req.time)}</span>
          </div>
          <div class="request-skill-section">
            <div class="request-skill-label">Requested skill</div>
            <span class="request-skill-tag">${escapeHtml(req.skill)}</span>
            <div>Offers ${escapeHtml(req.offeredSkill)}</div>
          </div>
          <div class="request-message-quote">${escapeHtml(req.message)}</div>
          <div class="session-details"></div>
        </div>
        <div class="request-actions-row"></div>`;
      const actions = card.querySelector('.request-actions-row');
      const action = (label, handler, secondary = false) => {
        const button = document.createElement('button');
        button.className = secondary ? 'btn-req-decline' : 'btn-req-accept';
        button.textContent = label;
        button.onclick = handler;
        actions.appendChild(button);
      };
      if (req.status === 'pending') {
        action('Accept', () => this.openScheduleModal(req.id, req.name, req.skill));
        action('Decline', () => this.declineRequest(req.id, req.name), true);
      } else if (req.status === 'accepted') {
        card.querySelector('.session-details').textContent = [req.scheduledPlatform,req.scheduledDate,req.scheduledNotes].filter(Boolean).join(' · ');
        action('Message', () => this.openChatWith(req.sender_id, req.name, req.avatar));
      } else if (req.status === 'declined') {
        action('Undo decline', () => this.undoDecline(req.id, req.name), true);
      }

      grid.appendChild(card);
    });
  }

  async declineRequest(reqId, name) {
    try {
      await this.api('api/requests.php?action=update_status', {
        method: 'POST',
        body: { id: reqId, status: 'declined' }
      });
      this.showToast(`Declined request from ${name}.`, 'info');
      this.fetchRequests();
    } catch (err) {
      this.showToast('Failed to decline request.', 'info');
    }
  }

  async undoDecline(reqId, name) {
    try {
      await this.api('api/requests.php?action=update_status', {
        method: 'POST',
        body: { id: reqId, status: 'pending' }
      });
      this.showToast(`Request from ${name} restored to Pending!`, 'success');
      this.fetchRequests();
    } catch (err) {
      this.showToast('Failed to restore request.', 'info');
    }
  }

  async fetchProfile() {
    if (!this.isLoggedIn) return;
    try {
      const res = await this.api('api/profile.php');
      if (res && res.profile) {
        this.currentUser = res.profile;
        this.renderProfile();
      }
    } catch (err) {
      console.warn('Profile fetch error:', err);
    }
  }

  /**
   * Upload a new profile picture.
   * @param {File}    file        The image File object from a file input.
   * @param {boolean} isFromModal If true, show uploading state on the modal preview too.
   */
  async uploadAvatar(file, isFromModal = false) {
    // Client-side size guard (5 MB)
    if (file.size > 5 * 1024 * 1024) {
      this.showToast('Image is too large. Please choose a file under 5 MB.', 'info');
      return;
    }

    // Optimistic local preview using an object URL
    const localUrl = URL.createObjectURL(file);
    const heroAvatar = document.getElementById('profile-hero-avatar');
    const navAvatar = document.getElementById('nav-user-avatar');
    const modalPreview = document.getElementById('edit-avatar-preview');
    const uploadBtn = document.getElementById('btn-trigger-avatar-upload');

    if (heroAvatar) heroAvatar.src = localUrl;
    if (navAvatar) navAvatar.src = localUrl;
    if (modalPreview) { modalPreview.src = localUrl; modalPreview.classList.add('uploading'); }
    if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Uploading…'; }

    try {
      const formData = new FormData();
      formData.append('avatar', file);

      // Pass FormData directly — api() detects it and skips JSON.stringify
      const res = await this.api('api/profile.php?action=upload_avatar', {
        method: 'POST',
        body: formData
      });

      if (res.success && res.profile) {
        this.currentUser = res.profile;
        this.renderProfile();
        this.renderNavbarUser();
      }

      modalPreview.src = avatarFor(this.currentUser.avatar, this.currentUser.full_name);
      this.showToast('Profile picture updated!', 'success');
    } catch (err) {
      // Revert previews on failure
      const fallback = avatarFor(this.currentUser?.avatar, this.currentUser?.full_name);
      if (heroAvatar) heroAvatar.src = fallback;
      if (navAvatar) navAvatar.src = fallback;
      if (modalPreview) modalPreview.src = fallback;
      this.showToast(err.message || 'Failed to upload image. Please try again.', 'info');
    } finally {
      URL.revokeObjectURL(localUrl);
      if (modalPreview) modalPreview.classList.remove('uploading');
      if (uploadBtn) { uploadBtn.disabled = false; uploadBtn.textContent = 'Choose photo'; }
      // Reset both file inputs so the same file can be re-selected
      const fi1 = document.getElementById('avatar-file-input');
      const fi2 = document.getElementById('modal-avatar-file-input');
      if (fi1) fi1.value = '';
      if (fi2) fi2.value = '';
    }
  }

  editTag(name, type) {
    byId('edit-tag-old-name').value = name;
    byId('edit-tag-type').value = type;
    byId('edit-tag-new-name').value = name.replace(/\s*✓$/, '');
    this.openModal(this.modalEditTag);
  }

  editListing(skill) {
    for (const [key, value] of Object.entries({
      id: skill.id, title: skill.title, mastery: skill.masteryLevel, category: skill.category, desc: skill.description
    })) byId('edit-skill-' + key).value = value;
    this.openModal(this.modalEditSkill);
  }

  bindProfileEdits() {
    const change = async (endpoint, body) => {
      try {
        const result = await this.api('api/' + endpoint, { method: 'POST', body });
        this.currentUser = result.profile;
        this.closeModals();
        this.showToast(result.message);
        this.refreshView();
      } catch (err) {
        this.showToast(err.message, 'info');
      }
    };
    byId('form-edit-skill').onsubmit = e => {
      e.preventDefault();
      change('skills.php?action=update', {
        id: byId('edit-skill-id').value,
        title: byId('edit-skill-title').value,
        category: byId('edit-skill-category').value,
        description: byId('edit-skill-desc').value,
        masteryLevel: byId('edit-skill-mastery').value
      });
    };
    byId('btn-delete-skill-modal').onclick = () => {
      if (confirm('Delete this listing and its teaching tag?')) {
        change('skills.php?action=delete', { id: byId('edit-skill-id').value });
      }
    };
    byId('form-edit-tag').onsubmit = e => {
      e.preventDefault();
      change('profile.php?action=edit_tag', {
        type: byId('edit-tag-type').value,
        old_name: byId('edit-tag-old-name').value,
        new_name: byId('edit-tag-new-name').value
      });
    };
    byId('btn-delete-tag-modal').onclick = () => {
      const type = byId('edit-tag-type').value;
      if (confirm(type === 'teach' ? 'Delete this tag and matching listings?' : 'Delete this tag?')) {
        change('profile.php?action=delete_tag', { skill_name: byId('edit-tag-old-name').value, type });
      }
    };
  }

  renderProfile() {
    if (!this.currentUser) return;
    const u = this.currentUser;

    const nameEl = document.getElementById('profile-user-name');
    const taglineEl = document.getElementById('profile-tagline');
    const bioEl = document.getElementById('profile-bio');

    const heroAvatar = document.getElementById('profile-hero-avatar');

    if (nameEl) nameEl.textContent = u.full_name || u.name;
    if (taglineEl) taglineEl.textContent = u.tagline;
    if (bioEl) bioEl.textContent = u.bio;

    heroAvatar.src = avatarFor(u.avatar, u.full_name);
    heroAvatar.alt = u.full_name;

    // Render Contact Info Action Buttons
    const btnPhone = document.getElementById('profile-btn-phone');
    const txtPhone = document.getElementById('profile-phone-text');
    const btnFb = document.getElementById('profile-btn-facebook');
    const txtFb = document.getElementById('profile-facebook-text');
    const contactRow = document.getElementById('profile-contact-actions');

    if (contactRow) {
      let hasAnyContact = false;
      if (u.phone && u.phone.trim()) {
        btnPhone.style.display = 'inline-flex';
        btnPhone.href = `tel:${u.phone.replace(/[^0-9+]/g, '') || u.phone}`;
        if (txtPhone) txtPhone.textContent = u.phone;
        hasAnyContact = true;
      } else {
        btnPhone.style.display = 'none';
      }

      if (u.facebook_url && u.facebook_url.trim()) {
        btnFb.style.display = 'inline-flex';
        const fbUrl = u.facebook_url.startsWith('http') ? u.facebook_url : `https://${u.facebook_url}`;
        btnFb.href = fbUrl;
        if (txtFb) txtFb.textContent = 'Facebook Profile';
        hasAnyContact = true;
      } else {
        btnFb.style.display = 'none';
      }

      contactRow.style.display = hasAnyContact ? 'flex' : 'none';
    }

    for (const type of ['teach', 'learn']) {
      const wrap = byId('profile-' + type + '-tags-wrap');
      wrap.replaceChildren();
      for (const name of (type === 'teach' ? u.skillsTeach : u.skillsLearn)) {
        const tag = document.createElement('button');
        tag.className = 'tag-' + type;
        tag.textContent = name.replace(/\s*✓$/, '');
        tag.title = 'Edit skill';
        tag.onclick = () => this.editTag(name, type);
        wrap.appendChild(tag);
      }
      const add = document.createElement('button');
      add.className = 'btn-add-skill-tag';
      add.textContent = 'Add skill';
      add.onclick = () => this.openAddSkillModal(type);
      wrap.appendChild(add);
    }

    const listings = byId('my-listings');
    listings.replaceChildren();
    for (const skill of u.marketplaceSkills) {
      const button = document.createElement('button');
      button.className = 'my-skill-item-card';
      const thumbnail = document.createElement('img');
      thumbnail.src = skill.image;
      thumbnail.alt = '';
      thumbnail.loading = 'lazy';
      button.append(thumbnail, skill.title + ' · Edit');
      button.onclick = () => this.editListing(skill);
      listings.appendChild(button);
    }
    if (!listings.childElementCount) listings.textContent = 'Share a skill to publish your first listing.';

    // Render Recent Exchanges
    const exchangesGrid = document.getElementById('recent-exchanges-grid');
    if (exchangesGrid && u.recentExchanges) {
      exchangesGrid.textContent = u.recentExchanges.length ? '' : 'Your exchanges will appear here.';
      u.recentExchanges.forEach(ex => {
        const card = document.createElement('div');
        card.className = 'exchange-card';
        const badgeClass = ex.type === 'taught' ? 'exchange-badge-taught' : 'exchange-badge-learned';
        const badgeLabel = ex.type === 'taught' ? 'Taught' : 'Learned';

        card.innerHTML = `
          <div class="exchange-card-top">
            <span class="${badgeClass}">${badgeLabel}</span>
            <span class="exchange-date">${escapeHtml(ex.time)}</span>
          </div>
          <div class="exchange-topic">${escapeHtml(ex.topic)}</div>
          <div class="exchange-partner">
            <img src="${escapeHtml(avatarFor(ex.partner_avatar, ex.partner_name))}" alt="${escapeHtml(ex.partner_name)}" class="exchange-partner-avatar" />
            <span>with ${escapeHtml(ex.partner_name)}</span>
          </div>
        `;
        exchangesGrid.appendChild(card);
      });
    }
  }

  /* ==========================================================================
     REAL-TIME POLLING LIFECYCLE
     ========================================================================== */

  /**
   * Start all background polling loops.
   * Called once after successful login / auth check.
   */
  startPolling() {
    if (!this.notifPollingInterval) {
      this.notifPollingInterval = setInterval(() => {
        if (this.isLoggedIn && !document.hidden) {
          this.loadNotifications();
        }
      }, 15000);
    }
  }

  /**
   * Stop all background polling loops.
   * Called on logout to prevent background requests after session ends.
   */
  stopPolling() {
    if (this.notifPollingInterval) {
      clearInterval(this.notifPollingInterval);
      this.notifPollingInterval = null;
    }
    this.stopChatPolling();
  }

  /** Start the 3-second chat message polling loop. */
  startChatPolling() {
    if (!this.chatPollingInterval) {
      this.chatPollingInterval = setInterval(() => {
        const drawer = this.chatDrawer;
        if (!document.hidden && drawer && drawer.classList.contains('open') && this.isLoggedIn) {
          if (this.chatPanel === 'list') this.loadChatUsers();
          else this.pollChatMessages();
        }
      }, 3000);
    }
  }

  /** Stop the chat polling loop (called when drawer closes). */
  stopChatPolling() {
    if (this.chatPollingInterval) {
      clearInterval(this.chatPollingInterval);
      this.chatPollingInterval = null;
    }
  }

  /* ==========================================================================
     NOTIFICATION HELPERS
     ========================================================================== */

  /**
   * Public wrapper for fetchNotifications().
   * Satisfies the loadNotifications() naming convention.
   */
  async loadNotifications() {
    return this.fetchNotifications();
  }

  /**
   * Toggle the notifications popover open/closed.
   * Fetches fresh data whenever it is opened.
   */
  toggleNotificationDropdown() {
    this.notificationsPopover.classList.toggle('open');
    this.userDropdownMenu.classList.remove('open');
    if (this.notificationsPopover.classList.contains('open')) {
      this.loadNotifications();
    }
  }

  /* ==========================================================================
     CHAT HELPERS
     ========================================================================== */

  /**
   * Toggle the chat box open/closed.
   * Do not pass this.toggleChat as a raw addEventListener callback
   * (that would lose `this`). Always wrap: () => this.toggleChat()
   */
  toggleChat(partnerName) {
    if (!this.isLoggedIn) return this.showAuth('signup');
    const drawer = this.chatDrawer;
    if (!drawer) return;

    const isOpen = drawer.classList.contains('open');

    if (isOpen && !partnerName) {
      this.closeChat();
      return;
    }

    drawer.classList.add('open');

    if (partnerName) {
      this.openChatWith(0, partnerName);
      return;
    }

    this.showChatList();
  }

  closeChat() {
    const drawer = this.chatDrawer;
    if (drawer) drawer.classList.remove('open');
    this.chatPanel = 'closed';
    this.stopChatPolling();
    this.activeChatPartnerId = 0;
    this.activeChatPartner = '';
    this.lastDirectory = null;
    byId('chatUserList').replaceChildren();
    this.getMessagesBox().replaceChildren();
    byId('messageInput').value = '';
  }

  showChatList() {
    this.chatPanel = 'list';
    byId('chat-search').hidden = false;
    byId('chat-search').value = '';
    this.startChatPolling();
    this.activeChatPartnerId = 0;
    this.activeChatPartner = '';
    const list = document.getElementById('chatUserList');
    const convo = document.getElementById('chatConversation');
    const backBtn = document.getElementById('btnChatBack');
    const nameEl = document.getElementById('chat-header-name');
    const avatarEl = document.getElementById('chat-header-avatar');
    if (list) list.style.display = 'block';
    if (convo) convo.style.display = 'none';
    if (backBtn) backBtn.style.display = 'none';
    if (nameEl) nameEl.textContent = 'Messages';
    avatarEl.hidden = true;
    this.filterChatUsers();
    this.loadChatUsers();
  }

  openChatWith(userId, partnerName, avatar) {
    const drawer = this.chatDrawer;
    if (!drawer) return;
    drawer.classList.add('open');

    this.getMessagesBox().replaceChildren();
    byId('messageInput').value = '';
    byId('chat-search').hidden = true;
    this.chatPanel = 'conversation';
    this.activeChatPartnerId = Number(userId) || 0;
    this.activeChatPartner = partnerName || '';
    this.lastChatMessageId = 0;

    const list = document.getElementById('chatUserList');
    const convo = document.getElementById('chatConversation');
    const backBtn = document.getElementById('btnChatBack');
    const nameEl = document.getElementById('chat-header-name');
    const avatarEl = document.getElementById('chat-header-avatar');
    if (list) list.style.display = 'none';
    if (convo) convo.style.display = 'flex';
    if (backBtn) backBtn.style.display = 'inline-flex';
    if (nameEl) nameEl.textContent = partnerName || 'Student';
    avatarEl.hidden = false;
    avatarEl.src = avatarFor(avatar, partnerName);
    avatarEl.alt = partnerName;

    byId('messageInput').focus();
    this.loadMessages();
    this.startChatPolling();
  }

  filterChatUsers() {
    const query = byId('chat-search').value.trim().toLocaleLowerCase();
    const list = byId('chatUserList');
    for (const button of list.querySelectorAll('button')) {
      button.hidden = !button.textContent.toLocaleLowerCase().includes(query);
    }
    list.querySelector('.no-match')?.remove();
    if (query && !list.querySelector('button:not([hidden])')) {
      const empty = document.createElement('p');
      empty.className = 'no-match';
      empty.textContent = 'No students found.';
      list.appendChild(empty);
    }
  }

  async loadChatUsers() {
    const list = document.getElementById('chatUserList');
    if (!list) return;
    try {
      const res = await this.api('api/messages.php?users=1');
      if (this.chatPanel !== 'list' || !this.chatDrawer.classList.contains('open')) return;
      const directory = JSON.stringify(res.users);
      if (this.lastDirectory === directory) return;
      this.lastDirectory = directory;
      list.innerHTML = '';
      if (!res.users || res.users.length === 0) {
        list.innerHTML = '<div style="padding:1.2rem;text-align:center;color:var(--text-muted);font-size:0.85rem;">No other students yet.</div>';
        return;
      }
      res.users.forEach((u) => {
        const item = document.createElement('button');
        item.className = 'chat-list-item';

        const img = document.createElement('img');
        img.src = avatarFor(u.avatar, u.full_name);
        img.alt = '';

        const info = document.createElement('div');
        const name = document.createElement('div');
        name.className = 'chat-list-item-name';
        name.textContent = u.full_name;
        const meta = document.createElement('div');
        meta.className = 'chat-list-item-meta';
        meta.textContent = u.university || 'Student';
        info.appendChild(name);
        info.appendChild(meta);

        item.appendChild(img);
        item.appendChild(info);
        if (Number(u.unread)) {
          const count = document.createElement('span');
          count.className = 'unread-messages';
          count.textContent = u.unread + ' new';
          item.appendChild(count);
        }
        item.addEventListener('click', () => {
          this.openChatWith(u.id, u.full_name, u.avatar);
        });
        list.appendChild(item);
      });
      this.filterChatUsers();
    } catch (err) {
      if (!list.childElementCount) list.textContent = 'Could not load students. Retrying…';
    }
  }

  getMessagesBox() {
    return byId('messagesContainer');
  }

  async sendChatMessage() {
    const input = byId('messageInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    if (!this.activeChatPartnerId && !this.activeChatPartner) {
      this.showToast('Pick a student from the chat list first.', 'info');
      return;
    }

    const partner = this.activeChatPartnerId;
    const session = this.session;
    input.value = '';
    try {
      await this.api('api/messages.php', {
        method: 'POST',
        body: { receiver_id: partner, partner_name: this.activeChatPartner, message: text }
      });
      if (partner === this.activeChatPartnerId) await this.pollChatMessages();
    } catch (err) {
      if (this.session !== session) return;
      if (!input.value && partner === this.activeChatPartnerId) input.value = text;
      this.showToast(err.message || 'Message could not be sent.', 'info');
    }
  }

  /* ==========================================================================
     INTERACTIONS & MODALS
     ========================================================================== */
  async openUserProfileModal(skillOrUser) {
    if (!skillOrUser) return;

    let user = skillOrUser;
    let rawId = skillOrUser.user_id || skillOrUser.id;
    if (typeof rawId === 'string' && rawId.startsWith('tag_')) {
      const parts = rawId.split('_');
      rawId = parts[1];
    }
    const numId = rawId ? Number(rawId) : null;

    // Fetch full user profile dynamically from API if we have an ID
    if (numId && !isNaN(numId) && numId > 0) {
      try {
        const res = await this.api(`api/profile.php?user_id=${numId}`);
        if (res && res.profile) {
          user = { ...skillOrUser, ...res.profile };
        }
      } catch (e) {
        console.warn('Using cached skill user details:', e);
      }
    }

    const instructorName = user.full_name || user.instructor || 'Student';
    const avatar = avatarFor(user.avatar, instructorName);
    const university = user.university || user.instructorUniversity || 'University';
    const tagline = user.tagline || user.instructorTagline || 'Student & Lifelong Learner';
    const bio = user.bio || user.instructorBio || user.description || 'Passionate about sharing skills and learning together 1-on-1.';
    const rating = user.rating || user.instructorRating || 5.0;
    const exchanges = user.exchanges_count ?? 0;
    const hours = user.hours_taught ?? 0;
    const phone = user.phone || user.instructorPhone || '';
    const fbUrl = user.facebook_url || user.instructorFacebook || '';

    // Populate Header & Info
    const avatarEl = document.getElementById('modal-user-avatar');
    const nameEl = document.getElementById('modal-user-name');
    const uniEl = document.getElementById('modal-user-uni');
    const taglineEl = document.getElementById('modal-user-tagline');
    const ratingEl = document.getElementById('modal-user-rating');
    const exchangesEl = document.getElementById('modal-user-exchanges');
    const hoursEl = document.getElementById('modal-user-hours');
    const bioEl = document.getElementById('modal-user-bio');

    avatarEl.src = avatar;
    avatarEl.alt = instructorName;
    if (nameEl) nameEl.textContent = instructorName;
    if (uniEl) uniEl.textContent = university;
    if (taglineEl) taglineEl.textContent = tagline;
    if (ratingEl) ratingEl.textContent = Number(rating).toFixed(1);
    if (exchangesEl) exchangesEl.textContent = exchanges;
    if (hoursEl) hoursEl.textContent = `${hours}h`;
    if (bioEl) bioEl.textContent = bio;

    // Populate Contact Buttons
    const btnPhone = document.getElementById('modal-user-btn-phone');
    const txtPhone = document.getElementById('modal-user-phone-text');
    const btnFb = document.getElementById('modal-user-btn-facebook');
    const contactsRow = document.getElementById('modal-user-contacts-row');

    let hasContact = false;
    if (phone && phone.trim()) {
      btnPhone.style.display = 'inline-flex';
      btnPhone.href = `tel:${phone.replace(/[^0-9+]/g, '') || phone}`;
      if (txtPhone) txtPhone.textContent = phone;
      hasContact = true;
    } else {
      btnPhone.style.display = 'none';
    }

    if (fbUrl && fbUrl.trim()) {
      btnFb.style.display = 'inline-flex';
      btnFb.href = fbUrl.startsWith('http') ? fbUrl : `https://${fbUrl}`;
      hasContact = true;
    } else {
      btnFb.style.display = 'none';
    }

    if (contactsRow) {
      contactsRow.style.display = hasContact ? 'flex' : 'none';
    }

    // Populate Skills I Teach Tags
    const teachTagsWrap = document.getElementById('modal-user-teach-tags');
    if (teachTagsWrap) {
      teachTagsWrap.innerHTML = '';
      const teachList = (user.skillsTeach && user.skillsTeach.length > 0) ? user.skillsTeach : (skillOrUser.title ? [skillOrUser.title] : ['Peer Tutoring']);
      teachList.forEach(t => {
        const tag = document.createElement('span');
        tag.className = 'tag-teach';
        tag.textContent = t.replace(/\s*✓$/, '');
        teachTagsWrap.appendChild(tag);
      });
    }

    // Populate Skills I Want to Learn Tags
    const learnTagsWrap = document.getElementById('modal-user-learn-tags');
    if (learnTagsWrap) {
      learnTagsWrap.innerHTML = '';
      const learnList = (user.skillsLearn && user.skillsLearn.length > 0) ? user.skillsLearn : ['Knowledge Exchange'];
      learnList.forEach(l => {
        const tag = document.createElement('span');
        tag.className = 'tag-learn';
        tag.textContent = l;
        learnTagsWrap.appendChild(tag);
      });
    }

    // Action Buttons
    const isMine = this.currentUser && ((numId && Number(numId) === Number(this.currentUser.id)));
    const msgBtn = document.getElementById('modal-user-btn-message');
    const connectBtn = document.getElementById('modal-user-btn-connect');

    if (msgBtn) {
      if (isMine) {
        msgBtn.textContent = 'View my profile';
        msgBtn.onclick = () => {
          this.closeModals();
          this.navigate('profile');
        };
      } else {
        const firstName = instructorName.split(' ')[0];
        msgBtn.textContent = `Message ${firstName}`;
        msgBtn.onclick = () => {
          this.closeModals();
          this.openChatWith(numId, instructorName, avatar);
        };
      }
    }

    if (connectBtn) {
      if (isMine) {
        connectBtn.textContent = 'Edit profile';
        connectBtn.onclick = () => {
          this.closeModals();
          document.getElementById('btn-open-edit-profile').click();
        };
      } else {
        connectBtn.textContent = 'Request exchange';
        connectBtn.onclick = () => {
          this.closeModals();
          const targetTitle = skillOrUser.title || (user.skillsTeach && user.skillsTeach[0]) || 'Skill Tutoring';
          const targetCat = skillOrUser.category || 'Development';
          this.openConnectModal(targetTitle, targetCat, instructorName, numId);
        };
      }
    }

    this.openModal(this.modalUserProfile);
  }

  openConnectModal(skillTitle, category, instructor, userId) {
    this.connectReceiverId = userId;
    const skills = this.currentUser.skillsTeach.map(name => name.replace(/\s*✓$/, ''));
    const select = byId('connect-offered-skill');
    select.replaceChildren(...[...new Set([...skills, 'General Peer Tutoring'])].map(name => new Option(name, name)));
    document.getElementById('connect-target-skill').value = skillTitle;
    document.getElementById('connect-target-instructor').value = instructor;
    document.getElementById('connect-skill-display').value = `${skillTitle} (${category}) with ${instructor}`;
    document.getElementById('modal-connect-subtitle').textContent = `Propose an exchange with ${instructor}.`;
    this.openModal(this.modalConnect);
  }

  openScheduleModal(reqId, senderName, skillTitle) {
    document.getElementById('schedule-req-id').value = reqId;
    document.getElementById('schedule-subtitle').textContent = `Schedule your session with ${senderName} for ${skillTitle}.`;

    // Default next day 2:00 PM
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(14, 0, 0, 0);
    const localIso = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    document.getElementById('schedule-date').value = localIso;

    this.openModal(this.modalSchedule);
  }

  openAddSkillModal(type = 'teach') {
    document.getElementById('add-skill-type').value = type;
    const title = document.getElementById('modal-add-skill-title');
    const subtitle = document.getElementById('modal-add-skill-subtitle');
    if (type === 'teach') {
      title.textContent = 'Add Skill to Teach';
      subtitle.textContent = 'Tags appear on your profile. To publish a listing with a cover image, use Share skill.';
    } else {
      title.textContent = 'Add Skill to Learn';
      subtitle.textContent = 'List a skill you want to learn from other students.';
    }
    this.openModal(this.modalAddSkill);
  }

  /**
   * Alias for toggleChat() — kept for backward compatibility.
   * All internal call-sites should prefer toggleChat().
   */
  openChat(partnerName) {
    this.toggleChat(partnerName);
  }

  messagesQuery() {
    if (this.activeChatPartnerId) {
      return `api/messages.php?receiver_id=${this.activeChatPartnerId}`;
    }
    return `api/messages.php?partner_name=${encodeURIComponent(this.activeChatPartner || '')}`;
  }

  async loadMessages() {
    const box = this.getMessagesBox();
    const query = this.messagesQuery();
    try {
      const res = await this.api(query + '&since_id=' + this.lastChatMessageId);
      if (query !== this.messagesQuery() || this.chatPanel !== 'conversation') return;
      if (res.partner) {
        this.activeChatPartnerId = Number(res.partner.id);
        const avatar = avatarFor(res.partner.avatar, res.partner.full_name);
        if (byId('chat-header-avatar').src !== avatar) byId('chat-header-avatar').src = avatar;
        byId('chat-header-name').textContent = res.partner.full_name;
      }
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 50;
      for (const msg of res.messages) {
        if (Number(msg.id) <= this.lastChatMessageId) continue;
        box.querySelector('[data-chat-placeholder]')?.remove();
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble ' + msg.direction;
        bubble.textContent = msg.message;
        box.appendChild(bubble);
        this.lastChatMessageId = Number(msg.id);
      }
      if (!box.childElementCount) box.innerHTML = '<p data-chat-placeholder>Send a message to start chatting.</p>';
      if (res.messages.length) {
        if (atBottom) box.scrollTop = box.scrollHeight;
        this.fetchNotifications();
      }
    } catch (err) {
      console.warn('Chat unavailable', err);
    }
  }

  pollChatMessages() {
    if (this.isLoggedIn && this.chatPanel === 'conversation') return this.loadMessages();
  }

  openModal(modalElement) {
    if (!this.isLoggedIn) return this.showAuth('signup');
    this.closeModals();
    if (modalElement) {
      this.lastFocus = document.activeElement;
      modalElement.setAttribute('role', 'dialog');
      modalElement.setAttribute('aria-modal', 'true');
      modalElement.setAttribute('aria-label', modalElement.querySelector('h2').textContent);
      modalElement.classList.add('open');
      modalElement.querySelector('.modal-close-btn').focus();
    }
  }

  closeModals() {
    const modals = document.querySelectorAll('.modal-overlay');
    modals.forEach(m => m.classList.remove('open'));
    this.lastFocus?.focus({ preventScroll: true });
    this.lastFocus = null;
  }

  showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast-message ${type}`;
    toast.textContent = message;

    container.replaceChildren(toast);

    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 4000);
  }
}

// Global App Initialization
document.addEventListener('DOMContentLoaded', () => {
  window.app = new SkillverseApp();
});
