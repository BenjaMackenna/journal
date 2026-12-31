// Las plantillas de fábrica viven en el código; solo se guardan las que se editan.
export const DEFAULT_TEMPLATES = [
  { id: 'diaria', title: 'Guiada diaria', orderedPrompts: ['¿Cómo llego hoy?', '¿Qué pasó?', '¿Qué sentí y por qué?', '¿Qué aprendí?', '¿Qué quiero recordar?', '¿Qué quiero intentar mañana?'] },
  { id: 'profunda', title: 'Reflexión profunda', orderedPrompts: ['Tema o situación', 'Hechos observables', 'Mi interpretación', 'Emociones, si quiero nombrarlas', 'Otras explicaciones posibles', 'Lo que sí puedo hacer', 'Aprendizaje', 'Cierre'] },
  { id: 'aprendizaje', title: 'Aprendizaje', orderedPrompts: ['¿Qué aprendí?', '¿De dónde viene?', '¿Cómo lo explicaría con mis palabras?', '¿Dónde lo puedo usar?'] },
  { id: 'manana', title: 'Mañana', orderedPrompts: ['Intención de hoy', 'Prioridad personal', 'Prioridad profesional'] },
].map((t) => ({ ...t, enabled: true, updatedAt: '' }));

export function mergeTemplates(stored) {
  const byId = new Map(stored.map((t) => [t.id, t]));
  const isDefault = new Set(DEFAULT_TEMPLATES.map((t) => t.id));
  return [...DEFAULT_TEMPLATES.map((t) => byId.get(t.id) ?? structuredClone(t)), ...stored.filter((t) => !isDefault.has(t.id))];
}

// Categoría sin preguntas ni bloques: una hoja continua.
export const FREE = 'libre';
export const FREE_LABEL = 'texto libre';

export const AREAS = ['personal', 'relaciones', 'trabajo', 'aprendizaje', 'ideas', 'gratitud', 'viajes'];

export const REVIEW_PROMPTS = {
  week: ['¿Qué hitos o decisiones tuvo la semana?', '¿Qué idea quiero conservar?', '¿Qué aprendí?', '¿Qué quiero para la próxima?'],
  month: ['¿Qué recuerdos quiero guardar?', '¿Qué se repitió este mes?', '¿Qué prioridades cambian?', '¿Qué preguntas ya no me ayudan?'],
};
