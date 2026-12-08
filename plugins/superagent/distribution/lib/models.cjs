'use strict';

const roles = ['router', 'teamLead', 'worker', 'tester', 'reviewer', 'checker', 'reproducer', 'watchdog'];

function validateModels(models) {
  if (models === undefined) return;
  if (!models || typeof models !== 'object' || Array.isArray(models))
    throw Error('models must be an object keyed by role');
  for (const [role, model] of Object.entries(models)) {
    if (!roles.includes(role)) throw Error('Unknown model role: ' + role);
    if (typeof model !== 'string' || !model.trim() || /[\s\x00-\x1f]/u.test(model) || model.startsWith('-'))
      throw Error('Expected a model ID for ' + role);
  }
}

module.exports = { validateModels };
