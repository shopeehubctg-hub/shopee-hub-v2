create index trademark_store_assignments_registry_version_idx
  on private.trademark_store_assignments (tenant_id, jurisdiction, trademark_id_key, registration_version);
