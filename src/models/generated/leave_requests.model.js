'use strict';
// AUTO-GENERADO por scripts/generate-models.js — NO EDITAR A MANO (tabla: leave_requests)
module.exports = (sequelize, DataTypes) => sequelize.define('LeaveRequest', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4, allowNull: true, field: 'id' },
    complexId: { type: DataTypes.UUID, allowNull: false, field: 'complex_id' },
    employeeId: { type: DataTypes.UUID, allowNull: false, field: 'employee_id' },
    leaveType: { type: DataTypes.ENUM('vacation', 'sick_leave', 'maternity', 'paternity', 'bereavement', 'unpaid_leave', 'paid_permission', 'work_accident', 'other'), allowNull: false, field: 'leave_type' },
    startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
    endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
    daysCount: { type: DataTypes.DECIMAL(5, 1), allowNull: false, field: 'days_count' },
    isPaid: { type: DataTypes.BOOLEAN, allowNull: true, field: 'is_paid' },
    status: { type: DataTypes.ENUM('pending', 'approved', 'rejected', 'cancelled'), allowNull: true, field: 'status' },
    reason: { type: DataTypes.TEXT, allowNull: true, field: 'reason' },
    requestedAt: { type: DataTypes.DATE, allowNull: true, field: 'requested_at' },
    approvedBy: { type: DataTypes.UUID, allowNull: true, field: 'approved_by' },
    approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
    rejectionReason: { type: DataTypes.TEXT, allowNull: true, field: 'rejection_reason' },
    certificateDocumentId: { type: DataTypes.UUID, allowNull: true, field: 'certificate_document_id' },
    createdBy: { type: DataTypes.UUID, allowNull: true, field: 'created_by' },
    updatedBy: { type: DataTypes.UUID, allowNull: true, field: 'updated_by' },
}, { tableName: 'leave_requests', underscored: true, timestamps: true, createdAt: 'createdAt', updatedAt: 'updatedAt', paranoid: true, deletedAt: 'deletedAt' });
