/** Web AI login menu dictionaries. */

/** Locale namespace owned by the Web AI login UI. */
export const NS = 'webai'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'menu.title': '网页版 AI 登录',
  'menu.hint': '登录完成后，在对话里输入「跑一次网页版体检」。',
  'menu.none': '当前没有可用的网页版 AI 站点。',
  'menu.loadFailed': '读取站点失败：{message}',
  'site.login': '登录',
  'site.relogin': '重新登录',
  'site.loggedIn': '已登录',
  'site.checking': '检测登录状态…',
  'site.busy': '正在打开登录窗口…',
  'site.ok': '已登录（用时 {seconds} 秒），后续问答可以直接使用。',
  'site.failed': '登录未完成：{message}',
} satisfies Record<string, string>

/** Locale key union. */
export type WebAiKey = keyof typeof zh

/** English dictionary checked against the Chinese key set. */
export const en = {
  'menu.title': 'Web AI sign-in',
  'menu.hint': 'After signing in, type "Run a web AI probe" in the conversation.',
  'menu.none': 'No web AI sites are available yet.',
  'menu.loadFailed': 'Could not load sites: {message}',
  'site.login': 'Sign in',
  'site.relogin': 'Sign in again',
  'site.loggedIn': 'Signed in',
  'site.checking': 'Checking sign-in state…',
  'site.busy': 'Opening the sign-in window…',
  'site.ok': 'Signed in ({seconds}s). Later asks can use this site directly.',
  'site.failed': 'Sign-in did not complete: {message}',
} satisfies Record<WebAiKey, string>

/** Japanese copy. */
export const ja = {
  'menu.title': 'Web AI ログイン',
  'menu.hint': 'ログイン後、会話で「Web AI チェックを実行」と入力してください。',
  'menu.none': '利用できる Web AI サイトがありません。',
  'menu.loadFailed': 'サイト一覧を読み込めませんでした：{message}',
  'site.login': 'ログイン',
  'site.relogin': '再ログイン',
  'site.loggedIn': 'ログイン済み',
  'site.checking': 'ログイン状態を確認中…',
  'site.busy': 'ログイン画面を開いています…',
  'site.ok': 'ログイン済み（{seconds} 秒）。以降の質問に使えます。',
  'site.failed': 'ログインが完了しませんでした：{message}',
} satisfies Record<WebAiKey, string>

/** Spanish copy. */
export const es = {
  'menu.title': 'Inicio de sesión de IA web',
  'menu.hint': 'Tras iniciar sesión, escribe "Ejecutar una prueba de IA web" en la conversación.',
  'menu.none': 'No hay sitios de IA web disponibles.',
  'menu.loadFailed': 'No se pudieron cargar los sitios: {message}',
  'site.login': 'Iniciar sesión',
  'site.relogin': 'Iniciar sesión de nuevo',
  'site.loggedIn': 'Sesión iniciada',
  'site.checking': 'Comprobando el estado de sesión…',
  'site.busy': 'Abriendo la ventana de acceso…',
  'site.ok': 'Sesión iniciada ({seconds} s). Ya puedes usar este sitio.',
  'site.failed': 'No se completó el acceso: {message}',
} satisfies Record<WebAiKey, string>

/** French copy. */
export const fr = {
  'menu.title': 'Connexion aux IA Web',
  'menu.hint': 'Après la connexion, tapez « Lancer un contrôle IA web » dans la conversation.',
  'menu.none': 'Aucun site d’IA Web disponible.',
  'menu.loadFailed': 'Impossible de charger les sites : {message}',
  'site.login': 'Se connecter',
  'site.relogin': 'Se reconnecter',
  'site.loggedIn': 'Connecté',
  'site.checking': 'Vérification de l’état de connexion…',
  'site.busy': 'Ouverture de la fenêtre de connexion…',
  'site.ok': 'Connecté ({seconds} s). Ce site est utilisable.',
  'site.failed': 'Connexion non terminée : {message}',
} satisfies Record<WebAiKey, string>

/** German copy. */
export const de = {
  'menu.title': 'Web-AI-Anmeldung',
  'menu.hint': 'Nach der Anmeldung „Web-AI-Prüfung ausführen" in die Konversation eingeben.',
  'menu.none': 'Keine Web-AI-Standorte verfügbar.',
  'menu.loadFailed': 'Standorte konnten nicht geladen werden: {message}',
  'site.login': 'Anmelden',
  'site.relogin': 'Erneut anmelden',
  'site.loggedIn': 'Angemeldet',
  'site.checking': 'Anmeldestatus wird geprüft…',
  'site.busy': 'Anmeldefenster wird geöffnet…',
  'site.ok': 'Angemeldet ({seconds} s). Der Standort ist nutzbar.',
  'site.failed': 'Anmeldung nicht abgeschlossen: {message}',
} satisfies Record<WebAiKey, string>

/** Russian copy. */
export const ru = {
  'menu.title': 'Вход в Web AI',
  'menu.hint': 'После входа введите в диалоге «Запустить проверку Web AI».',
  'menu.none': 'Нет доступных сайтов Web AI.',
  'menu.loadFailed': 'Не удалось загрузить сайты: {message}',
  'site.login': 'Войти',
  'site.relogin': 'Войти снова',
  'site.loggedIn': 'Вы вошли',
  'site.checking': 'Проверяем состояние входа…',
  'site.busy': 'Открываем окно входа…',
  'site.ok': 'Вы вошли ({seconds} с). Сайт можно использовать.',
  'site.failed': 'Вход не завершён: {message}',
} satisfies Record<WebAiKey, string>

/** Portuguese copy. */
export const pt = {
  'menu.title': 'Login de IA Web',
  'menu.hint': 'Após entrar, digite "Executar uma verificação de IA web" na conversa.',
  'menu.none': 'Nenhum site de IA Web disponível.',
  'menu.loadFailed': 'Não foi possível carregar os sites: {message}',
  'site.login': 'Entrar',
  'site.relogin': 'Entrar novamente',
  'site.loggedIn': 'Conectado',
  'site.checking': 'Verificando o estado de login…',
  'site.busy': 'Abrindo a janela de login…',
  'site.ok': 'Conectado ({seconds} s). O site já pode ser usado.',
  'site.failed': 'Login não concluído: {message}',
} satisfies Record<WebAiKey, string>
