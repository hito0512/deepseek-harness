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
} satisfies Record<WorkbenchKey, string>
