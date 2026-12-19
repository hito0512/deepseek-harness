/** Web AI header icon dictionaries. */

/** Locale namespace owned by the Web AI login UI. */
export const NS = 'webai'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'group.label': '网页版 AI 登录入口',
  'header.loadFailed': '读取站点失败：{message}',
  'header.none': '当前没有可用的网页版 AI 站点。',
  'site.login': '登录',
  'site.logout': '退出登录',
  'site.loggedIn': '已登录',
  'site.checking': '检测登录状态…',
  'site.busy': '正在打开登录窗口…',
  'site.ok': '已登录（用时 {seconds} 秒）。',
  'site.failed': '登录未完成：{message}',
  'site.checkFailed': '登录自检未通过：{message}',
  'site.checkFalse': '自检仍显示未登录，请重试',
  'site.logoutFailed': '退出失败：{message}',
  'site.loginLabel': '登录 {name}',
  'site.loggedInLabel': '{name} 已登录，打开退出菜单',
} satisfies Record<string, string>

/** Locale key union. */
export type WebAiKey = keyof typeof zh

/** English dictionary checked against the Chinese key set. */
export const en = {
  'group.label': 'Web AI sign-in',
  'header.loadFailed': 'Could not load sites: {message}',
  'header.none': 'No web AI sites are available yet.',
  'site.login': 'Sign in',
  'site.logout': 'Sign out',
  'site.loggedIn': 'Signed in',
  'site.checking': 'Checking sign-in state…',
  'site.busy': 'Opening the sign-in window…',
  'site.ok': 'Signed in ({seconds}s).',
  'site.failed': 'Sign-in did not complete: {message}',
  'site.checkFailed': 'Sign-in check failed: {message}',
  'site.checkFalse': 'The check still reports signed out; please retry',
  'site.logoutFailed': 'Sign-out failed: {message}',
  'site.loginLabel': 'Sign in to {name}',
  'site.loggedInLabel': '{name} signed in; open sign-out menu',
} satisfies Record<WebAiKey, string>

/** Japanese copy. */
export const ja = {
  'group.label': 'Web AI ログイン',
  'header.loadFailed': 'サイト一覧を読み込めませんでした：{message}',
  'header.none': '利用できる Web AI サイトがありません。',
  'site.login': 'ログイン',
  'site.logout': 'ログアウト',
  'site.loggedIn': 'ログイン済み',
  'site.checking': 'ログイン状態を確認中…',
  'site.busy': 'ログイン画面を開いています…',
  'site.ok': 'ログイン済み（{seconds} 秒）。',
  'site.failed': 'ログインが完了しませんでした：{message}',
  'site.checkFailed': 'ログイン確認に失敗しました：{message}',
  'site.checkFalse': '確認でも未ログインでした。もう一度お試しください',
  'site.logoutFailed': 'ログアウトに失敗しました：{message}',
  'site.loginLabel': '{name} にログイン',
  'site.loggedInLabel': '{name} はログイン済み、ログアウトメニューを開く',
} satisfies Record<WebAiKey, string>

/** Spanish copy. */
export const es = {
  'group.label': 'Inicio de sesión de IA web',
  'header.loadFailed': 'No se pudieron cargar los sitios: {message}',
  'header.none': 'No hay sitios de IA web disponibles.',
  'site.login': 'Iniciar sesión',
  'site.logout': 'Cerrar sesión',
  'site.loggedIn': 'Sesión iniciada',
  'site.checking': 'Comprobando el estado de sesión…',
  'site.busy': 'Abriendo la ventana de acceso…',
  'site.ok': 'Sesión iniciada ({seconds} s).',
  'site.failed': 'No se completó el acceso: {message}',
  'site.checkFailed': 'No se pudo comprobar el acceso: {message}',
  'site.checkFalse': 'La comprobación sigue indicando que no hay sesión; inténtalo de nuevo',
  'site.logoutFailed': 'No se pudo cerrar la sesión: {message}',
  'site.loginLabel': 'Iniciar sesión en {name}',
  'site.loggedInLabel': '{name}: sesión iniciada; abrir menú de salida',
} satisfies Record<WebAiKey, string>

/** French copy. */
export const fr = {
  'group.label': 'Connexion aux IA Web',
  'header.loadFailed': 'Impossible de charger les sites : {message}',
  'header.none': 'Aucun site d’IA Web disponible.',
  'site.login': 'Se connecter',
  'site.logout': 'Se déconnecter',
  'site.loggedIn': 'Connecté',
  'site.checking': 'Vérification de l’état de connexion…',
  'site.busy': 'Ouverture de la fenêtre de connexion…',
  'site.ok': 'Connecté ({seconds} s).',
  'site.failed': 'Connexion non terminée : {message}',
  'site.checkFailed': 'Vérification de connexion impossible : {message}',
  'site.checkFalse': 'La vérification indique toujours l’absence de connexion ; réessayez',
  'site.logoutFailed': 'Déconnexion impossible : {message}',
  'site.loginLabel': 'Se connecter à {name}',
  'site.loggedInLabel': '{name} connecté ; ouvrir le menu de déconnexion',
} satisfies Record<WebAiKey, string>

/** German copy. */
export const de = {
  'group.label': 'Web-AI-Anmeldung',
  'header.loadFailed': 'Standorte konnten nicht geladen werden: {message}',
  'header.none': 'Keine Web-AI-Standorte verfügbar.',
  'site.login': 'Anmelden',
  'site.logout': 'Abmelden',
  'site.loggedIn': 'Angemeldet',
  'site.checking': 'Anmeldestatus wird geprüft…',
  'site.busy': 'Anmeldefenster wird geöffnet…',
  'site.ok': 'Angemeldet ({seconds} s).',
  'site.failed': 'Anmeldung nicht abgeschlossen: {message}',
  'site.checkFailed': 'Anmeldeprüfung fehlgeschlagen: {message}',
  'site.checkFalse': 'Die Prüfung meldet weiterhin keine Anmeldung; bitte erneut versuchen',
  'site.logoutFailed': 'Abmeldung fehlgeschlagen: {message}',
  'site.loginLabel': 'Bei {name} anmelden',
  'site.loggedInLabel': '{name} angemeldet; Abmeldemenü öffnen',
} satisfies Record<WebAiKey, string>

/** Russian copy. */
export const ru = {
  'group.label': 'Вход в Web AI',
  'header.loadFailed': 'Не удалось загрузить сайты: {message}',
  'header.none': 'Нет доступных сайтов Web AI.',
  'site.login': 'Войти',
  'site.logout': 'Выйти',
  'site.loggedIn': 'Вы вошли',
  'site.checking': 'Проверяем состояние входа…',
  'site.busy': 'Открываем окно входа…',
  'site.ok': 'Вы вошли ({seconds} с).',
  'site.failed': 'Вход не завершён: {message}',
  'site.checkFailed': 'Не удалось проверить вход: {message}',
  'site.checkFalse': 'Проверка всё равно показывает выход; попробуйте снова',
  'site.logoutFailed': 'Не удалось выйти: {message}',
  'site.loginLabel': 'Войти в {name}',
  'site.loggedInLabel': '{name}: вы вошли, открыть меню выхода',
} satisfies Record<WebAiKey, string>

/** Portuguese copy. */
export const pt = {
  'group.label': 'Login de IA Web',
  'header.loadFailed': 'Não foi possível carregar os sites: {message}',
  'header.none': 'Nenhum site de IA Web disponível.',
  'site.login': 'Entrar',
  'site.logout': 'Sair',
  'site.loggedIn': 'Conectado',
  'site.checking': 'Verificando o estado de login…',
  'site.busy': 'Abrindo a janela de login…',
  'site.ok': 'Conectado ({seconds} s).',
  'site.failed': 'Login não concluído: {message}',
  'site.checkFailed': 'Falha ao verificar o login: {message}',
  'site.checkFalse': 'A verificação ainda mostra que não há login; tente novamente',
  'site.logoutFailed': 'Falha ao sair: {message}',
  'site.loginLabel': 'Entrar em {name}',
  'site.loggedInLabel': '{name} conectado; abrir menu de saída',
} satisfies Record<WebAiKey, string>
