/** Web AI login menu dictionaries. */

/** Locale namespace owned by the Web AI login UI. */
export const NS = 'webai'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'menu.title': '网页版 AI 登录',
  'menu.hint': '选择站点后会自动打开 Edge 登录窗口；扫码和验证码需要你手动完成。登录态按站点分别保存，之后问答走无头浏览器。',
  'menu.none': '当前没有可用的网页版 AI 站点。',
  'menu.loadFailed': '读取站点失败：{message}',
  'site.login': '登录',
  'site.busy': '正在打开登录窗口…',
  'site.ok': '已登录（用时 {seconds} 秒），后续问答可以直接使用。',
  'site.failed': '登录未完成：{message}',
} satisfies Record<string, string>

/** Locale key union. */
export type WebAiKey = keyof typeof zh

/** English dictionary checked against the Chinese key set. */
export const en = {
  'menu.title': 'Web AI sign-in',
  'menu.hint': 'Choosing a site opens its Edge sign-in window; scan codes and captchas are completed by you. Each site keeps its own login profile, and later asks run headless.',
  'menu.none': 'No web AI sites are available yet.',
  'menu.loadFailed': 'Could not load sites: {message}',
  'site.login': 'Sign in',
  'site.busy': 'Opening the sign-in window…',
  'site.ok': 'Signed in ({seconds}s). Later asks can use this site directly.',
  'site.failed': 'Sign-in did not complete: {message}',
} satisfies Record<WebAiKey, string>

/** Japanese copy. */
export const ja = {
  'menu.title': 'Web AI ログイン',
  'menu.hint': 'サイトを選ぶと Edge のログイン画面が開きます。QR コードや認証コードは手動で入力してください。ログイン状態はサイトごとに保存され、以降の質問はヘッドレスで実行されます。',
  'menu.none': '利用できる Web AI サイトがありません。',
  'menu.loadFailed': 'サイト一覧を読み込めませんでした：{message}',
  'site.login': 'ログイン',
  'site.busy': 'ログイン画面を開いています…',
  'site.ok': 'ログイン済み（{seconds} 秒）。以降の質問に使えます。',
  'site.failed': 'ログインが完了しませんでした：{message}',
} satisfies Record<WebAiKey, string>

/** Spanish copy. */
export const es = {
  'menu.title': 'Inicio de sesión de IA web',
  'menu.hint': 'Al elegir un sitio se abre su ventana de acceso en Edge; los códigos QR y CAPTCHA los completas tú. Cada sitio guarda su propio perfil y las preguntas posteriores se ejecutan sin interfaz.',
  'menu.none': 'No hay sitios de IA web disponibles.',
  'menu.loadFailed': 'No se pudieron cargar los sitios: {message}',
  'site.login': 'Iniciar sesión',
  'site.busy': 'Abriendo la ventana de acceso…',
  'site.ok': 'Sesión iniciada ({seconds} s). Ya puedes usar este sitio.',
  'site.failed': 'No se completó el acceso: {message}',
} satisfies Record<WebAiKey, string>

/** French copy. */
export const fr = {
  'menu.title': 'Connexion aux IA Web',
  'menu.hint': 'Choisir un site ouvre sa fenêtre de connexion Edge ; QR codes et CAPTCHA sont saisis par vous. Chaque site conserve son profil et les questions suivantes s’exécutent sans interface.',
  'menu.none': 'Aucun site d’IA Web disponible.',
  'menu.loadFailed': 'Impossible de charger les sites : {message}',
  'site.login': 'Se connecter',
  'site.busy': 'Ouverture de la fenêtre de connexion…',
  'site.ok': 'Connecté ({seconds} s). Ce site est utilisable.',
  'site.failed': 'Connexion non terminée : {message}',
} satisfies Record<WebAiKey, string>

/** German copy. */
export const de = {
  'menu.title': 'Web-AI-Anmeldung',
  'menu.hint': 'Die Auswahl eines Standorts öffnet dessen Edge-Anmeldefenster; QR-Codes und CAPTCHAs gibst du selbst ein. Jeder Standort behält sein Profil, spätere Anfragen laufen ohne Oberfläche.',
  'menu.none': 'Keine Web-AI-Standorte verfügbar.',
  'menu.loadFailed': 'Standorte konnten nicht geladen werden: {message}',
  'site.login': 'Anmelden',
  'site.busy': 'Anmeldefenster wird geöffnet…',
  'site.ok': 'Angemeldet ({seconds} s). Der Standort ist nutzbar.',
  'site.failed': 'Anmeldung nicht abgeschlossen: {message}',
} satisfies Record<WebAiKey, string>

/** Russian copy. */
export const ru = {
  'menu.title': 'Вход в Web AI',
  'menu.hint': 'При выборе сайта откроется окно входа в Edge; QR-коды и капчу вводите вы. Каждый сайт хранит свой профиль, последующие запросы выполняются без интерфейса.',
  'menu.none': 'Нет доступных сайтов Web AI.',
  'menu.loadFailed': 'Не удалось загрузить сайты: {message}',
  'site.login': 'Войти',
  'site.busy': 'Открываем окно входа…',
  'site.ok': 'Вы вошли ({seconds} с). Сайт можно использовать.',
  'site.failed': 'Вход не завершён: {message}',
} satisfies Record<WebAiKey, string>

/** Portuguese copy. */
export const pt = {
  'menu.title': 'Login de IA Web',
  'menu.hint': 'Ao escolher um site, a janela de login no Edge é aberta; QR codes e CAPTCHAs são concluídos por você. Cada site mantém seu perfil e as perguntas seguintes rodam sem interface.',
  'menu.none': 'Nenhum site de IA Web disponível.',
  'menu.loadFailed': 'Não foi possível carregar os sites: {message}',
  'site.login': 'Entrar',
  'site.busy': 'Abrindo a janela de login…',
  'site.ok': 'Conectado ({seconds} s). O site já pode ser usado.',
  'site.failed': 'Login não concluído: {message}',
} satisfies Record<WebAiKey, string>
