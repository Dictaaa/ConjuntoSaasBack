'use strict';
/**
 * Carga los modelos generados (src/models/generated), aplica las asociaciones y exporta
 * { sequelize, Sequelize, models... }. Las asociaciones/ajustes propios se agregan al final.
 */
const fs = require('fs');
const path = require('path');
const { DataTypes } = require('sequelize');
const { sequelize, Sequelize } = require('../config/database');

const dir = path.join(__dirname, 'generated');
const models = {};
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.model.js'))) {
  const model = require(path.join(dir, file))(sequelize, DataTypes);
  models[model.name] = model;
}
require(path.join(dir, '_associations.js'))(models);

// ---- Asociaciones / extensiones manuales (las generadas se sobrescriben al regenerar) ----
// Ej.: models.Unit.belongsToMany(models.Person, { through: models.UnitOwnership, ... })

module.exports = { sequelize, Sequelize, ...models };
