const { query } = require("../config/db");
const { toDoc, toDocs, defineTable } = require("../db/helpers");

// Saved ChirpStack tenant API keys (table tenant_credentials). apiTokenEnc is the AES-256-GCM sealed token (never plain text).
const table = defineTable("tenant_credentials", {
  columns: ["id", "tenantName", "tenantId", "apiKeyId", "apiTokenEnc", "createdBy", "lastValidatedAt", "lastValidationOk"],
  timestamps: true,
});

// the columns the list shows: everything except the token
const SAFE = "id, tenant_name, tenant_id, api_key_id, created_by, last_validated_at, last_validation_ok, created_at, updated_at";

module.exports = {
  // newest first, WITHOUT the encrypted token
  list: async () => toDocs(await query(`SELECT ${SAFE} FROM tenant_credentials ORDER BY tenant_name, created_at`)),
  findById: table.findById,                       // with the encrypted token (for the server only)
  findByTenantId: async (tenantId) => toDoc((await query("SELECT * FROM tenant_credentials WHERE tenant_id = $1", [tenantId])).rows[0]),
  create: (fields) => table.insert(fields),       // fields.id is chosen by the service (it is part of the encryption)
  update: (id, fields) => table.update(id, fields),
  remove: (id) => table.removeById(id),
  // the tenant was renamed / deleted in ChirpStack from the Network page; returns how many saved keys changed
  renameTenant: async (tenantId, name) =>
    (await query("UPDATE tenant_credentials SET tenant_name = $2, updated_at = now() WHERE tenant_id = $1 AND tenant_name <> $2", [tenantId, name])).rowCount,
  removeByTenantId: async (tenantId) => (await query("DELETE FROM tenant_credentials WHERE tenant_id = $1", [tenantId])).rowCount,
  // when the token was last checked against ChirpStack
  markValidation: (id, ok) => table.update(id, { lastValidatedAt: new Date(), lastValidationOk: !!ok }),
};
