'use strict';
const { crudRouter } = require('../../core/crudRouter');
const svc = require('./persons.service');
const v = require('./persons.validator');
module.exports = crudRouter({ service: svc, permission: 'persons', schemas: { create: v.create, update: v.update, query: v.query } });
