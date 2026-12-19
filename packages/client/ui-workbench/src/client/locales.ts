/** Scene workbench dictionaries. */

/** Locale namespace owned by the workbench UI. */
export const NS = 'workbench'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'panel': '工作台',
  'task.confirm': '确认',
  'executor.label': '场景执行方',
  'executor.placeholder': '执行方：未选',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': '主页面',
  'scene.handover': '交接并新开',
  'scene.handingOver': '交接中…',
  'scene.handoverTitle': '把当前会话进度写进本域 §〇 并新开干净会话',
} satisfies Record<string, string>

/**
 * Locale keys shared by the workbench dictionaries.
 */
export type WorkbenchKey = keyof typeof zh

/**
 * English locale dictionary for the workbench.
 */
export const en = {
  'panel': 'Workbench',
  'task.confirm': 'Done',
  'executor.label': 'Scene executor',
  'executor.placeholder': 'Executor: none',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Home',
  'scene.handover': 'Handover & new',
  'scene.handingOver': 'Handing over…',
  'scene.handoverTitle': 'Write this session’s progress to §〇 and open a fresh session',
} satisfies Record<WorkbenchKey, string>

/**
 * Japanese locale dictionary for the workbench.
 */
export const ja = {
  'panel': 'ワークベンチ',
  'task.confirm': '確認',
  'executor.label': 'シナリオ実行者',
  'executor.placeholder': '実行者：未選択',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'ホーム',
  'scene.handover': '引き継いで新規',
  'scene.handingOver': '引き継ぎ中…',
  'scene.handoverTitle': '現在のセッションの進捗を §〇 に書き、新しいセッションを開く',
} satisfies Record<WorkbenchKey, string>

/**
 * Spanish locale dictionary for the workbench.
 */
export const es = {
  'panel': 'Banco de trabajo',
  'task.confirm': 'Confirmar',
  'executor.label': 'Ejecutor de escena',
  'executor.placeholder': 'Ejecutor: ninguno',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Inicio',
  'scene.handover': 'Entregar y abrir',
  'scene.handingOver': 'Entregando…',
  'scene.handoverTitle': 'Guardar el progreso de esta sesión en §〇 y abrir una sesión nueva',
} satisfies Record<WorkbenchKey, string>

/**
 * French locale dictionary for the workbench.
 */
export const fr = {
  'panel': 'Atelier',
  'task.confirm': 'Confirmer',
  'executor.label': 'Exécuteur de scène',
  'executor.placeholder': 'Exécuteur : aucun',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Accueil',
  'scene.handover': 'Relais et nouvelle',
  'scene.handingOver': 'Transmission…',
  'scene.handoverTitle': 'Enregistrer la progression de cette session dans §〇 et ouvrir une nouvelle session',
} satisfies Record<WorkbenchKey, string>

/**
 * German locale dictionary for the workbench.
 */
export const de = {
  'panel': 'Arbeitsplatz',
  'task.confirm': 'Bestätigen',
  'executor.label': 'Szenen-Ausführer',
  'executor.placeholder': 'Ausführer: keine',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Startseite',
  'scene.handover': 'Übergabe & neu',
  'scene.handingOver': 'Übergabe läuft…',
  'scene.handoverTitle': 'Fortschritt dieser Sitzung in §〇 sichern und eine neue Sitzung öffnen',
} satisfies Record<WorkbenchKey, string>

/**
 * Russian locale dictionary for the workbench.
 */
export const ru = {
  'panel': 'Рабочее место',
  'task.confirm': 'Подтвердить',
  'executor.label': 'Исполнитель сцены',
  'executor.placeholder': 'Исполнитель: не выбран',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Главная',
  'scene.handover': 'Передать и открыть',
  'scene.handingOver': 'Передача…',
  'scene.handoverTitle': 'Записать прогресс этой сессии в §〇 и открыть новую сессию',
} satisfies Record<WorkbenchKey, string>

/**
 * Portuguese locale dictionary for the workbench.
 */
export const pt = {
  'panel': 'Banco de trabalho',
  'task.confirm': 'Confirmar',
  'executor.label': 'Executor de cena',
  'executor.placeholder': 'Executor: nenhum',
  'executor.workbuddy': 'WorkBuddy',
  'executor.qwen': 'Qwen',
  'homeScene': 'Início',
  'scene.handover': 'Passar e abrir',
  'scene.handingOver': 'Passando…',
  'scene.handoverTitle': 'Gravar o progresso desta sessão em §〇 e abrir uma nova sessão',
} satisfies Record<WorkbenchKey, string>
