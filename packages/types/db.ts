
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "account_entries": {
                  Row: {
                    "bank_paise": number | null,"capital_paise": number | null,"created_at": string,"drawings_paise": number | null,"id": string,"loans_paise": number | null,"month": string,"note": string | null,"org_id": string,"other_assets_paise": number | null,"other_liabilities_paise": number | null,"outlet_id": string,"supplier_dues_paise": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_paise"?: number | null,"capital_paise"?: number | null,"created_at"?: string,"drawings_paise"?: number | null,"id"?: string,"loans_paise"?: number | null,"month": string,"note"?: string | null,"org_id": string,"other_assets_paise"?: number | null,"other_liabilities_paise"?: number | null,"outlet_id": string,"supplier_dues_paise"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "bank_paise"?: number | null,"capital_paise"?: number | null,"created_at"?: string,"drawings_paise"?: number | null,"id"?: string,"loans_paise"?: number | null,"month"?: string,"note"?: string | null,"org_id"?: string,"other_assets_paise"?: number | null,"other_liabilities_paise"?: number | null,"outlet_id"?: string,"supplier_dues_paise"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_entries_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "account_entries_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_membership_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity": string,"entity_id": string | null,"id": string,"org_id": string,"outlet_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_membership_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity": string,"entity_id"?: string | null,"id"?: string,"org_id": string,"outlet_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_membership_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity"?: string,"entity_id"?: string | null,"id"?: string,"org_id"?: string,"outlet_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_membership_id_fkey"
      columns: ["actor_membership_id"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_movements": {
                  Row: {
                    "amount_paise": number,"by_membership": string | null,"by_name": string,"category": string | null,"created_at": string,"id": string,"kind": string,"org_id": string,"outlet_id": string,"purpose": string,"reason": string,"shift_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"by_membership"?: string | null,"by_name": string,"category"?: string | null,"created_at": string,"id": string,"kind": string,"org_id": string,"outlet_id": string,"purpose"?: string,"reason": string,"shift_id": string
                  }
                  Update: {
                    "amount_paise"?: number,"by_membership"?: string | null,"by_name"?: string,"category"?: string | null,"created_at"?: string,"id"?: string,"kind"?: string,"org_id"?: string,"outlet_id"?: string,"purpose"?: string,"reason"?: string,"shift_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_movements_by_membership_fkey"
      columns: ["by_membership"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_movements_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "cash_movements_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "cash_movements_shift_id_org_id_fkey"
      columns: ["shift_id","org_id"]
isOneToOne: false
      referencedRelation: "shift_summaries"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "cash_movements_shift_id_org_id_fkey"
      columns: ["shift_id","org_id"]
isOneToOne: false
      referencedRelation: "shifts"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"name": string,"org_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"sort"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"cup_counts": {
                  Row: {
                    "business_date": string,"counted": number,"counted_by": string | null,"counted_by_name": string | null,"created_at": string,"device_id": string | null,"expected": number,"id": string,"kind": string,"org_id": string,"outlet_id": string,"raw_material_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"counted": number,"counted_by"?: string | null,"counted_by_name"?: string | null,"created_at"?: string,"device_id"?: string | null,"expected": number,"id"?: string,"kind": string,"org_id": string,"outlet_id": string,"raw_material_id": string,"updated_at"?: string
                  }
                  Update: {
                    "business_date"?: string,"counted"?: number,"counted_by"?: string | null,"counted_by_name"?: string | null,"created_at"?: string,"device_id"?: string | null,"expected"?: number,"id"?: string,"kind"?: string,"org_id"?: string,"outlet_id"?: string,"raw_material_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cup_counts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "cup_counts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "cup_counts_raw_material_id_org_id_fkey"
      columns: ["raw_material_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"customer_receipts": {
                  Row: {
                    "amount_paise": number,"business_date": string,"by_membership": string | null,"by_name": string,"created_at": string,"customer_phone": string,"device_id": string,"id": string,"kind": string,"mode": string,"note": string | null,"order_id": string | null,"org_id": string,"outlet_id": string,"shift_id": string | null,"synced_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"business_date": string,"by_membership"?: string | null,"by_name": string,"created_at": string,"customer_phone": string,"device_id": string,"id": string,"kind": string,"mode": string,"note"?: string | null,"order_id"?: string | null,"org_id": string,"outlet_id": string,"shift_id"?: string | null,"synced_at"?: string
                  }
                  Update: {
                    "amount_paise"?: number,"business_date"?: string,"by_membership"?: string | null,"by_name"?: string,"created_at"?: string,"customer_phone"?: string,"device_id"?: string,"id"?: string,"kind"?: string,"mode"?: string,"note"?: string | null,"order_id"?: string | null,"org_id"?: string,"outlet_id"?: string,"shift_id"?: string | null,"synced_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_receipts_by_membership_fkey"
      columns: ["by_membership"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_receipts_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "customer_receipts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "customer_receipts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "created_at": string,"id": string,"name": string | null,"note": string | null,"org_id": string,"phone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"note"?: string | null,"org_id": string,"phone": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string | null,"note"?: string | null,"org_id"?: string,"phone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"day_targets": {
                  Row: {
                    "created_at": string,"day": string,"id": string,"org_id": string,"outlet_id": string,"set_by": string | null,"target_paise": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"day": string,"id"?: string,"org_id": string,"outlet_id": string,"set_by"?: string | null,"target_paise": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"day"?: string,"id"?: string,"org_id"?: string,"outlet_id"?: string,"set_by"?: string | null,"target_paise"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "day_targets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "day_targets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"device_pairings": {
                  Row: {
                    "code_hash": string,"created_at": string,"created_by": string | null,"device_id": string | null,"expires_at": string,"id": string,"label": string,"org_id": string,"outlet_id": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"created_by"?: string | null,"device_id"?: string | null,"expires_at": string,"id"?: string,"label": string,"org_id": string,"outlet_id": string,"used_at"?: string | null
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"created_by"?: string | null,"device_id"?: string | null,"expires_at"?: string,"id"?: string,"label"?: string,"org_id"?: string,"outlet_id"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "device_pairings_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_pairings_device_id_fkey"
      columns: ["device_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "device_pairings_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "device_pairings_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"devices": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string | null,"id": string,"install_id": string | null,"kind": string,"label": string,"last_seen_at": string | null,"org_id": string,"outlet_id": string,"revoked_at": string | null,"secret_hash": string | null,"sync_report": Json | null,"sync_reported_at": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"install_id"?: string | null,"kind"?: string,"label": string,"last_seen_at"?: string | null,"org_id": string,"outlet_id": string,"revoked_at"?: string | null,"secret_hash"?: string | null,"sync_report"?: Json | null,"sync_reported_at"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"install_id"?: string | null,"kind"?: string,"label"?: string,"last_seen_at"?: string | null,"org_id"?: string,"outlet_id"?: string,"revoked_at"?: string | null,"secret_hash"?: string | null,"sync_report"?: Json | null,"sync_reported_at"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devices_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_outlet_id_fkey"
      columns: ["outlet_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devices_outlet_id_fkey"
      columns: ["outlet_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id"]
    },{
      foreignKeyName: "devices_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"discount_presets": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"kind": string,"name": string,"org_id": string,"sort": number,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"kind": string,"name": string,"org_id": string,"sort"?: number,"value": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"kind"?: string,"name"?: string,"org_id"?: string,"sort"?: number,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "discount_presets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "amount_paise": number,"category": string,"created_at": string,"created_by": string | null,"deleted_at": string | null,"id": string,"note": string | null,"org_id": string,"outlet_id": string | null,"paid_via": string,"shift_id": string | null,"spent_on": string,"updated_at": string,"vendor": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"category": string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"id": string,"note"?: string | null,"org_id": string,"outlet_id"?: string | null,"paid_via": string,"shift_id"?: string | null,"spent_on": string,"updated_at"?: string,"vendor"?: string | null
                  }
                  Update: {
                    "amount_paise"?: number,"category"?: string,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"id"?: string,"note"?: string | null,"org_id"?: string,"outlet_id"?: string | null,"paid_via"?: string,"shift_id"?: string | null,"spent_on"?: string,"updated_at"?: string,"vendor"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "expenses_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"feedback": {
                  Row: {
                    "comment": string | null,"created_at": string,"order_id": string,"org_id": string,"outlet_id": string,"rating": number
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string | null,"created_at"?: string,"order_id": string,"org_id": string,"outlet_id": string,"rating": number
                  }
                  Update: {
                    "comment"?: string | null,"created_at"?: string,"order_id"?: string,"org_id"?: string,"outlet_id"?: string,"rating"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "feedback_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "feedback_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "feedback_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"fixed_assets": {
                  Row: {
                    "bought_on": string,"cost_paise": number,"created_at": string,"id": string,"name": string,"org_id": string,"outlet_id": string,"sold_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bought_on": string,"cost_paise": number,"created_at"?: string,"id"?: string,"name": string,"org_id": string,"outlet_id": string,"sold_on"?: string | null
                  }
                  Update: {
                    "bought_on"?: string,"cost_paise"?: number,"created_at"?: string,"id"?: string,"name"?: string,"org_id"?: string,"outlet_id"?: string,"sold_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "fixed_assets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "fixed_assets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"item_modifier_groups": {
                  Row: {
                    "group_id": string,"item_id": string,"org_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"item_id": string,"org_id": string,"sort"?: number
                  }
                  Update: {
                    "group_id"?: string,"item_id"?: string,"org_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_modifier_groups_group_id_org_id_fkey"
      columns: ["group_id","org_id"]
isOneToOne: false
      referencedRelation: "modifier_groups"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "item_modifier_groups_item_id_org_id_fkey"
      columns: ["item_id","org_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"item_outlet_overrides": {
                  Row: {
                    "id": string,"is_available": boolean,"item_id": string,"org_id": string,"outlet_id": string,"price_paise": number | null,"updated_at": string,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"is_available"?: boolean,"item_id": string,"org_id": string,"outlet_id": string,"price_paise"?: number | null,"updated_at"?: string,"variant_id"?: string | null
                  }
                  Update: {
                    "id"?: string,"is_available"?: boolean,"item_id"?: string,"org_id"?: string,"outlet_id"?: string,"price_paise"?: number | null,"updated_at"?: string,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_outlet_overrides_item_id_org_id_fkey"
      columns: ["item_id","org_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "item_outlet_overrides_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "item_outlet_overrides_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "item_outlet_overrides_variant_id_org_id_fkey"
      columns: ["variant_id","org_id"]
isOneToOne: false
      referencedRelation: "item_variants"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"item_variants": {
                  Row: {
                    "id": string,"item_id": string,"name": string,"org_id": string,"price_paise": number,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"item_id": string,"name": string,"org_id": string,"price_paise": number,"sort"?: number
                  }
                  Update: {
                    "id"?: string,"item_id"?: string,"name"?: string,"org_id"?: string,"price_paise"?: number,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_variants_item_id_org_id_fkey"
      columns: ["item_id","org_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"items": {
                  Row: {
                    "category_id": string,"code": string,"created_at": string,"description": string | null,"food": Database["public"]['Enums']["food_type"],"id": string,"is_active": boolean,"name": string,"org_id": string,"price_paise": number,"sort": number,"tax_rate_bp": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category_id": string,"code": string,"created_at"?: string,"description"?: string | null,"food"?: Database["public"]['Enums']["food_type"],"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"price_paise": number,"sort"?: number,"tax_rate_bp"?: number,"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string,"code"?: string,"created_at"?: string,"description"?: string | null,"food"?: Database["public"]['Enums']["food_type"],"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"price_paise"?: number,"sort"?: number,"tax_rate_bp"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "items_category_id_org_id_fkey"
      columns: ["category_id","org_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"kots": {
                  Row: {
                    "business_date": string,"cancelled": boolean,"changes": NonNullable<Json>,"created_at": string,"created_by": string | null,"created_by_name": string,"device_code": string,"device_id": string,"id": string,"items": NonNullable<Json>,"kitchen_status": Database["public"]['Enums']["kitchen_status"],"kot_seq": number,"order_id": string,"org_id": string,"outlet_id": string,"preparing_at": string | null,"ready_at": string | null,"served_at": string | null,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"cancelled"?: boolean,"changes"?: NonNullable<Json>,"created_at": string,"created_by"?: string | null,"created_by_name": string,"device_code": string,"device_id": string,"id": string,"items": NonNullable<Json>,"kitchen_status"?: Database["public"]['Enums']["kitchen_status"],"kot_seq": number,"order_id": string,"org_id": string,"outlet_id": string,"preparing_at"?: string | null,"ready_at"?: string | null,"served_at"?: string | null,"updated_at"?: string,"version": number
                  }
                  Update: {
                    "business_date"?: string,"cancelled"?: boolean,"changes"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"created_by_name"?: string,"device_code"?: string,"device_id"?: string,"id"?: string,"items"?: NonNullable<Json>,"kitchen_status"?: Database["public"]['Enums']["kitchen_status"],"kot_seq"?: number,"order_id"?: string,"org_id"?: string,"outlet_id"?: string,"preparing_at"?: string | null,"ready_at"?: string | null,"served_at"?: string | null,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "kots_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kots_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "kots_order_id_org_id_fkey"
      columns: ["order_id","org_id"]
isOneToOne: false
      referencedRelation: "running_orders"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "kots_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "kots_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"loyalty_cards": {
                  Row: {
                    "created_at": string,"customer_id": string,"id": string,"last_stamp_at": string | null,"lifetime_stamps": number,"org_id": string,"outlet_id": string,"phone": string,"points": number,"stamps": number,"version": number,"welcome_given": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"customer_id": string,"id"?: string,"last_stamp_at"?: string | null,"lifetime_stamps"?: number,"org_id": string,"outlet_id": string,"phone": string,"points"?: number,"stamps"?: number,"version"?: number,"welcome_given"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"customer_id"?: string,"id"?: string,"last_stamp_at"?: string | null,"lifetime_stamps"?: number,"org_id"?: string,"outlet_id"?: string,"phone"?: string,"points"?: number,"stamps"?: number,"version"?: number,"welcome_given"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_cards_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "loyalty_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_cards_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_cards_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_cards_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"loyalty_customers": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"phone": string,"same_as": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"name": string,"phone": string,"same_as"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"phone"?: string,"same_as"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_customers_same_as_fkey"
      columns: ["same_as"]
isOneToOne: false
      referencedRelation: "loyalty_customers"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_display_keys": {
                  Row: {
                    "created_at": string,"org_id": string,"pair_code_expires_at": string | null,"pair_code_hash": string | null,"paired_at": string | null,"secret": string | null,"stamp_point_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"org_id": string,"pair_code_expires_at"?: string | null,"pair_code_hash"?: string | null,"paired_at"?: string | null,"secret"?: string | null,"stamp_point_id": string
                  }
                  Update: {
                    "created_at"?: string,"org_id"?: string,"pair_code_expires_at"?: string | null,"pair_code_hash"?: string | null,"paired_at"?: string | null,"secret"?: string | null,"stamp_point_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_display_keys_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_display_keys_stamp_point_id_fkey"
      columns: ["stamp_point_id"]
isOneToOne: true
      referencedRelation: "loyalty_stamp_points"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_events": {
                  Row: {
                    "created_at": string,"id": string,"org_id": string,"payload": NonNullable<Json>,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"org_id": string,"payload"?: NonNullable<Json>,"type": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"org_id"?: string,"payload"?: NonNullable<Json>,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_intents": {
                  Row: {
                    "claimed_at": string | null,"claimed_by": string | null,"created_at": string,"expires_at": string,"id": string,"ip": string | null,"method": string,"org_id": string,"outlet_id": string,"qr_step": number | null,"stamp_point_id": string,"ua": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "claimed_at"?: string | null,"claimed_by"?: string | null,"created_at"?: string,"expires_at": string,"id"?: string,"ip"?: string | null,"method": string,"org_id": string,"outlet_id": string,"qr_step"?: number | null,"stamp_point_id": string,"ua"?: string | null
                  }
                  Update: {
                    "claimed_at"?: string | null,"claimed_by"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"ip"?: string | null,"method"?: string,"org_id"?: string,"outlet_id"?: string,"qr_step"?: number | null,"stamp_point_id"?: string,"ua"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_intents_claimed_by_fkey"
      columns: ["claimed_by"]
isOneToOne: false
      referencedRelation: "loyalty_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_intents_stamp_point_id_fkey"
      columns: ["stamp_point_id"]
isOneToOne: false
      referencedRelation: "loyalty_stamp_points"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_outlet_settings": {
                  Row: {
                    "org_id": string,"outlet_id": string,"stamps_needed": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "org_id": string,"outlet_id": string,"stamps_needed": number,"updated_at"?: string
                  }
                  Update: {
                    "org_id"?: string,"outlet_id"?: string,"stamps_needed"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_outlet_settings_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_outlet_settings_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_outlet_settings_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"loyalty_programs": {
                  Row: {
                    "bill_match_minutes": number,"is_active": boolean,"org_id": string,"rules": NonNullable<Json>,"stamp_mode": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_match_minutes"?: number,"is_active"?: boolean,"org_id": string,"rules": NonNullable<Json>,"stamp_mode"?: string,"updated_at"?: string
                  }
                  Update: {
                    "bill_match_minutes"?: number,"is_active"?: boolean,"org_id"?: string,"rules"?: NonNullable<Json>,"stamp_mode"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_programs_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_rewards": {
                  Row: {
                    "card_id": string,"code": string,"customer_id": string,"expires_at": string | null,"id": string,"order_id": string | null,"org_id": string,"redeemed_at": string | null,"redeemed_by": string | null,"redeemed_outlet_id": string | null,"reward": NonNullable<Json>,"status": string,"tier_index": number | null,"title": string,"unlocked_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"code": string,"customer_id": string,"expires_at"?: string | null,"id"?: string,"order_id"?: string | null,"org_id": string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"redeemed_outlet_id"?: string | null,"reward": NonNullable<Json>,"status"?: string,"tier_index"?: number | null,"title": string,"unlocked_at"?: string
                  }
                  Update: {
                    "card_id"?: string,"code"?: string,"customer_id"?: string,"expires_at"?: string | null,"id"?: string,"order_id"?: string | null,"org_id"?: string,"redeemed_at"?: string | null,"redeemed_by"?: string | null,"redeemed_outlet_id"?: string | null,"reward"?: NonNullable<Json>,"status"?: string,"tier_index"?: number | null,"title"?: string,"unlocked_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_rewards_card_id_org_id_fkey"
      columns: ["card_id","org_id"]
isOneToOne: false
      referencedRelation: "loyalty_cards"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_rewards_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "loyalty_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_rewards_redeemed_by_fkey"
      columns: ["redeemed_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    }
                  ]
                },"loyalty_stamp_points": {
                  Row: {
                    "created_at": string,"display_paired_at": string | null,"id": string,"is_active": boolean,"kind": string,"label": string,"last_counter": number | null,"org_id": string,"outlet_id": string,"tag_password": string | null,"tag_uid": string | null,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_paired_at"?: string | null,"id"?: string,"is_active"?: boolean,"kind": string,"label": string,"last_counter"?: number | null,"org_id": string,"outlet_id": string,"tag_password"?: string | null,"tag_uid"?: string | null,"token": string
                  }
                  Update: {
                    "created_at"?: string,"display_paired_at"?: string | null,"id"?: string,"is_active"?: boolean,"kind"?: string,"label"?: string,"last_counter"?: number | null,"org_id"?: string,"outlet_id"?: string,"tag_password"?: string | null,"tag_uid"?: string | null,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_stamp_points_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_stamp_points_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"loyalty_stamps": {
                  Row: {
                    "card_id": string,"count": number,"created_at": string,"customer_id": string,"decided_at": string | null,"decided_by": string | null,"id": string,"intent_id": string | null,"method": string,"org_id": string,"outlet_id": string,"pos_order_id": string | null,"reason": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"count"?: number,"created_at"?: string,"customer_id": string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"intent_id"?: string | null,"method": string,"org_id": string,"outlet_id": string,"pos_order_id"?: string | null,"reason"?: string | null,"status"?: string
                  }
                  Update: {
                    "card_id"?: string,"count"?: number,"created_at"?: string,"customer_id"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"intent_id"?: string | null,"method"?: string,"org_id"?: string,"outlet_id"?: string,"pos_order_id"?: string | null,"reason"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loyalty_stamps_card_id_org_id_fkey"
      columns: ["card_id","org_id"]
isOneToOne: false
      referencedRelation: "loyalty_cards"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_stamps_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "loyalty_customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_stamps_decided_by_fkey"
      columns: ["decided_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_stamps_intent_id_fkey"
      columns: ["intent_id"]
isOneToOne: true
      referencedRelation: "loyalty_intents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loyalty_stamps_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "loyalty_stamps_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"org_id": string,"outlet_ids": (string)[],"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"org_id": string,"outlet_ids"?: (string)[],"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"org_id"?: string,"outlet_ids"?: (string)[],"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"modifier_groups": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"org_id": string,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"org_id": string,"sort"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"org_id"?: string,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "modifier_groups_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"modifiers": {
                  Row: {
                    "group_id": string,"id": string,"is_active": boolean,"name": string,"org_id": string,"price_paise": number,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"id"?: string,"is_active"?: boolean,"name": string,"org_id": string,"price_paise"?: number,"sort"?: number
                  }
                  Update: {
                    "group_id"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"org_id"?: string,"price_paise"?: number,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "modifiers_group_id_org_id_fkey"
      columns: ["group_id","org_id"]
isOneToOne: false
      referencedRelation: "modifier_groups"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "discount_paise": number,"id": string,"item_id": string | null,"line_total_paise": number,"loyalty_reward_id": string | null,"modifiers": NonNullable<Json>,"name": string,"note": string | null,"order_id": string,"org_id": string,"outlet_id": string,"qty": number,"sort": number,"tax_rate_bp": number,"unit_paise": number,"variant_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "discount_paise"?: number,"id": string,"item_id"?: string | null,"line_total_paise": number,"loyalty_reward_id"?: string | null,"modifiers"?: NonNullable<Json>,"name": string,"note"?: string | null,"order_id": string,"org_id": string,"outlet_id": string,"qty": number,"sort"?: number,"tax_rate_bp": number,"unit_paise": number,"variant_name"?: string | null
                  }
                  Update: {
                    "discount_paise"?: number,"id"?: string,"item_id"?: string | null,"line_total_paise"?: number,"loyalty_reward_id"?: string | null,"modifiers"?: NonNullable<Json>,"name"?: string,"note"?: string | null,"order_id"?: string,"org_id"?: string,"outlet_id"?: string,"qty"?: number,"sort"?: number,"tax_rate_bp"?: number,"unit_paise"?: number,"variant_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_id_org_id_fkey"
      columns: ["order_id","org_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "bill_discount": Json | null,"bill_number": string,"bill_seq": number,"billed_by": string | null,"billed_by_name": string,"business_date": string,"cgst_paise": number,"channel": string | null,"channel_fee_bp": number | null,"channel_order_id": string | null,"created_at": string,"customer_name": string | null,"customer_phone": string | null,"device_id": string,"discount_approved_by": string | null,"discount_paise": number,"discount_reason": string | null,"financial_year": string,"gst_scheme": string,"id": string,"item_total_paise": number,"order_type": string,"org_id": string,"outlet_id": string,"prices_include_tax": boolean,"replaces_order_id": string | null,"round_off_paise": number,"sgst_paise": number,"shift_id": string | null,"status": Database["public"]['Enums']["order_status"],"synced_at": string,"table_label": string | null,"tax_rounding": string,"taxable_paise": number,"total_paise": number,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_discount"?: Json | null,"bill_number": string,"bill_seq": number,"billed_by"?: string | null,"billed_by_name": string,"business_date": string,"cgst_paise": number,"channel"?: string | null,"channel_fee_bp"?: number | null,"channel_order_id"?: string | null,"created_at": string,"customer_name"?: string | null,"customer_phone"?: string | null,"device_id": string,"discount_approved_by"?: string | null,"discount_paise"?: number,"discount_reason"?: string | null,"financial_year": string,"gst_scheme": string,"id": string,"item_total_paise": number,"order_type": string,"org_id": string,"outlet_id": string,"prices_include_tax": boolean,"replaces_order_id"?: string | null,"round_off_paise": number,"sgst_paise": number,"shift_id"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"synced_at"?: string,"table_label"?: string | null,"tax_rounding": string,"taxable_paise": number,"total_paise": number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "bill_discount"?: Json | null,"bill_number"?: string,"bill_seq"?: number,"billed_by"?: string | null,"billed_by_name"?: string,"business_date"?: string,"cgst_paise"?: number,"channel"?: string | null,"channel_fee_bp"?: number | null,"channel_order_id"?: string | null,"created_at"?: string,"customer_name"?: string | null,"customer_phone"?: string | null,"device_id"?: string,"discount_approved_by"?: string | null,"discount_paise"?: number,"discount_reason"?: string | null,"financial_year"?: string,"gst_scheme"?: string,"id"?: string,"item_total_paise"?: number,"order_type"?: string,"org_id"?: string,"outlet_id"?: string,"prices_include_tax"?: boolean,"replaces_order_id"?: string | null,"round_off_paise"?: number,"sgst_paise"?: number,"shift_id"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"synced_at"?: string,"table_label"?: string | null,"tax_rounding"?: string,"taxable_paise"?: number,"total_paise"?: number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_billed_by_fkey"
      columns: ["billed_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "orders_discount_approved_by_fkey"
      columns: ["discount_approved_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "orders_voided_by_fkey"
      columns: ["voided_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    }
                  ]
                },"org_sheets": {
                  Row: {
                    "created_at": string,"dashboard_spreadsheet_id": string | null,"folder_id": string,"org_id": string,"shared_with": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dashboard_spreadsheet_id"?: string | null,"folder_id": string,"org_id": string,"shared_with"?: (string)[]
                  }
                  Update: {
                    "created_at"?: string,"dashboard_spreadsheet_id"?: string | null,"folder_id"?: string,"org_id"?: string,"shared_with"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_sheets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"orgs": {
                  Row: {
                    "created_at": string,"customer_code": string,"day_close_hour": number,"grace_days": number,"gst_scheme": string,"gstin": string | null,"id": string,"modules": (string)[],"name": string,"plan": string,"prices_include_tax": boolean,"slug": string,"timezone": string,"usage": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"customer_code"?: string,"day_close_hour"?: number,"grace_days"?: number,"gst_scheme"?: string,"gstin"?: string | null,"id"?: string,"modules"?: (string)[],"name": string,"plan"?: string,"prices_include_tax"?: boolean,"slug": string,"timezone"?: string,"usage"?: NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"customer_code"?: string,"day_close_hour"?: number,"grace_days"?: number,"gst_scheme"?: string,"gstin"?: string | null,"id"?: string,"modules"?: (string)[],"name"?: string,"plan"?: string,"prices_include_tax"?: boolean,"slug"?: string,"timezone"?: string,"usage"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"outlet_hazri": {
                  Row: {
                    "created_at": string,"org_id": string,"outlet_id": string,"shop_id": string,"shop_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"org_id": string,"outlet_id": string,"shop_id": string,"shop_name": string
                  }
                  Update: {
                    "created_at"?: string,"org_id"?: string,"outlet_id"?: string,"shop_id"?: string,"shop_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outlet_hazri_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "outlet_hazri_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"outlet_platforms": {
                  Row: {
                    "created_at": string,"is_on": boolean,"keep_bp": number | null,"markup_bp": number,"org_id": string,"outlet_id": string,"platform": string,"prices": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"is_on"?: boolean,"keep_bp"?: number | null,"markup_bp"?: number,"org_id": string,"outlet_id": string,"platform": string,"prices"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"is_on"?: boolean,"keep_bp"?: number | null,"markup_bp"?: number,"org_id"?: string,"outlet_id"?: string,"platform"?: string,"prices"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "outlet_platforms_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "outlet_platforms_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"outlet_sheets": {
                  Row: {
                    "accounts_spreadsheet_id": string | null,"created_at": string,"last_attempt_at": string | null,"last_error": string | null,"last_synced_at": string | null,"org_id": string,"outlet_id": string,"spreadsheet_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accounts_spreadsheet_id"?: string | null,"created_at"?: string,"last_attempt_at"?: string | null,"last_error"?: string | null,"last_synced_at"?: string | null,"org_id": string,"outlet_id": string,"spreadsheet_id"?: string | null
                  }
                  Update: {
                    "accounts_spreadsheet_id"?: string | null,"created_at"?: string,"last_attempt_at"?: string | null,"last_error"?: string | null,"last_synced_at"?: string | null,"org_id"?: string,"outlet_id"?: string,"spreadsheet_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outlet_sheets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outlet_sheets_outlet_id_fkey"
      columns: ["outlet_id"]
isOneToOne: true
      referencedRelation: "outlets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "outlet_sheets_outlet_id_fkey"
      columns: ["outlet_id"]
isOneToOne: true
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id"]
    }
                  ]
                },"outlet_tables": {
                  Row: {
                    "area": string,"created_at": string,"id": string,"name": string,"org_id": string,"outlet_id": string,"seats": number | null,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "area"?: string,"created_at"?: string,"id"?: string,"name": string,"org_id": string,"outlet_id": string,"seats"?: number | null,"sort"?: number
                  }
                  Update: {
                    "area"?: string,"created_at"?: string,"id"?: string,"name"?: string,"org_id"?: string,"outlet_id"?: string,"seats"?: number | null,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "outlet_tables_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "outlet_tables_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"outlets": {
                  Row: {
                    "address": string | null,"city": string | null,"closes_at": string | null,"code": string,"created_at": string,"feedback_enabled": boolean,"id": string,"is_active": boolean,"is_store": boolean,"kots_enabled": boolean,"lock_note": string | null,"locked_at": string | null,"locked_by_name": string | null,"name": string,"opens_at": string | null,"org_id": string,"upi_vpa": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"city"?: string | null,"closes_at"?: string | null,"code": string,"created_at"?: string,"feedback_enabled"?: boolean,"id"?: string,"is_active"?: boolean,"is_store"?: boolean,"kots_enabled"?: boolean,"lock_note"?: string | null,"locked_at"?: string | null,"locked_by_name"?: string | null,"name": string,"opens_at"?: string | null,"org_id": string,"upi_vpa"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"city"?: string | null,"closes_at"?: string | null,"code"?: string,"created_at"?: string,"feedback_enabled"?: boolean,"id"?: string,"is_active"?: boolean,"is_store"?: boolean,"kots_enabled"?: boolean,"lock_note"?: string | null,"locked_at"?: string | null,"locked_by_name"?: string | null,"name"?: string,"opens_at"?: string | null,"org_id"?: string,"upi_vpa"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "outlets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount_paise": number,"created_at": string,"id": string,"mode": Database["public"]['Enums']["payment_mode"],"order_id": string,"org_id": string,"outlet_id": string,"tendered_paise": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"created_at": string,"id": string,"mode": Database["public"]['Enums']["payment_mode"],"order_id": string,"org_id": string,"outlet_id": string,"tendered_paise"?: number | null
                  }
                  Update: {
                    "amount_paise"?: number,"created_at"?: string,"id"?: string,"mode"?: Database["public"]['Enums']["payment_mode"],"order_id"?: string,"org_id"?: string,"outlet_id"?: string,"tendered_paise"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_order_id_org_id_fkey"
      columns: ["order_id","org_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"platform_payouts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"from_date": string,"id": string,"note": string | null,"org_id": string,"outlet_id": string,"platform": string,"received_paise": number,"reference": string | null,"to_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"from_date": string,"id"?: string,"note"?: string | null,"org_id": string,"outlet_id": string,"platform": string,"received_paise": number,"reference"?: string | null,"to_date": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"from_date"?: string,"id"?: string,"note"?: string | null,"org_id"?: string,"outlet_id"?: string,"platform"?: string,"received_paise"?: number,"reference"?: string | null,"to_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_payouts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "platform_payouts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "platform_payouts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string,"id": string,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name": string,"id": string,"phone"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string,"id"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"purchases": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"invoice_ref": string | null,"note": string | null,"org_id": string,"outlet_id": string,"purchased_on": string,"total_paise": number,"vendor_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"invoice_ref"?: string | null,"note"?: string | null,"org_id": string,"outlet_id": string,"purchased_on": string,"total_paise": number,"vendor_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"invoice_ref"?: string | null,"note"?: string | null,"org_id"?: string,"outlet_id"?: string,"purchased_on"?: string,"total_paise"?: number,"vendor_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchases_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchases_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "purchases_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "purchases_vendor_id_org_id_fkey"
      columns: ["vendor_id","org_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"raw_materials": {
                  Row: {
                    "batch_yield": number | null,"cost_paise_per_unit": number,"created_at": string,"id": string,"is_active": boolean,"is_cup": boolean,"low_stock_at": number,"name": string,"org_id": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_yield"?: number | null,"cost_paise_per_unit"?: number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_cup"?: boolean,"low_stock_at"?: number,"name": string,"org_id": string,"unit": string
                  }
                  Update: {
                    "batch_yield"?: number | null,"cost_paise_per_unit"?: number,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_cup"?: boolean,"low_stock_at"?: number,"name"?: string,"org_id"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "raw_materials_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"recipe_lines": {
                  Row: {
                    "created_at": string,"id": string,"item_id": string | null,"modifier_id": string | null,"org_id": string,"prepared_id": string | null,"qty": number,"raw_material_id": string,"variant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"item_id"?: string | null,"modifier_id"?: string | null,"org_id": string,"prepared_id"?: string | null,"qty": number,"raw_material_id": string,"variant_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"item_id"?: string | null,"modifier_id"?: string | null,"org_id"?: string,"prepared_id"?: string | null,"qty"?: number,"raw_material_id"?: string,"variant_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recipe_lines_item_id_org_id_fkey"
      columns: ["item_id","org_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "recipe_lines_modifier_id_org_id_fkey"
      columns: ["modifier_id","org_id"]
isOneToOne: false
      referencedRelation: "modifiers"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "recipe_lines_prepared_fk"
      columns: ["prepared_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "recipe_lines_raw_material_id_org_id_fkey"
      columns: ["raw_material_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "recipe_lines_variant_id_org_id_fkey"
      columns: ["variant_id","org_id"]
isOneToOne: false
      referencedRelation: "item_variants"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"running_orders": {
                  Row: {
                    "cancel_reason": string | null,"channel": string | null,"channel_order_id": string | null,"closed_at": string | null,"customer_name": string | null,"customer_phone": string | null,"device_id": string,"draft": Json | null,"id": string,"note": string | null,"opened_at": string,"opened_by": string | null,"opened_by_name": string,"order_type": string,"org_id": string,"outlet_id": string,"rev": number,"scheduled_for": string | null,"status": string,"table_label": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"channel"?: string | null,"channel_order_id"?: string | null,"closed_at"?: string | null,"customer_name"?: string | null,"customer_phone"?: string | null,"device_id": string,"draft"?: Json | null,"id": string,"note"?: string | null,"opened_at": string,"opened_by"?: string | null,"opened_by_name": string,"order_type": string,"org_id": string,"outlet_id": string,"rev"?: number,"scheduled_for"?: string | null,"status"?: string,"table_label"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"channel"?: string | null,"channel_order_id"?: string | null,"closed_at"?: string | null,"customer_name"?: string | null,"customer_phone"?: string | null,"device_id"?: string,"draft"?: Json | null,"id"?: string,"note"?: string | null,"opened_at"?: string,"opened_by"?: string | null,"opened_by_name"?: string,"order_type"?: string,"org_id"?: string,"outlet_id"?: string,"rev"?: number,"scheduled_for"?: string | null,"status"?: string,"table_label"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "running_orders_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "running_orders_opened_by_fkey"
      columns: ["opened_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "running_orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "running_orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"sales_targets": {
                  Row: {
                    "created_at": string,"id": string,"org_id": string,"outlet_id": string,"set_by": string | null,"target_paise": number,"updated_at": string,"week_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"org_id": string,"outlet_id": string,"set_by"?: string | null,"target_paise": number,"updated_at"?: string,"week_start": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"org_id"?: string,"outlet_id"?: string,"set_by"?: string | null,"target_paise"?: number,"updated_at"?: string,"week_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_targets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "sales_targets_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"shifts": {
                  Row: {
                    "business_date": string,"closed_at": string | null,"closed_by": string | null,"closed_by_name": string | null,"closing_count": Json | null,"counted_card_paise": number | null,"counted_cash_paise": number | null,"counted_upi_paise": number | null,"device_id": string,"expected_cash_paise": number | null,"id": string,"note": string | null,"opened_at": string,"opened_by": string | null,"opened_by_name": string,"opening_cash_paise": number,"opening_count": Json | null,"org_id": string,"outlet_id": string,"synced_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"closed_at"?: string | null,"closed_by"?: string | null,"closed_by_name"?: string | null,"closing_count"?: Json | null,"counted_card_paise"?: number | null,"counted_cash_paise"?: number | null,"counted_upi_paise"?: number | null,"device_id": string,"expected_cash_paise"?: number | null,"id": string,"note"?: string | null,"opened_at": string,"opened_by"?: string | null,"opened_by_name": string,"opening_cash_paise": number,"opening_count"?: Json | null,"org_id": string,"outlet_id": string,"synced_at"?: string
                  }
                  Update: {
                    "business_date"?: string,"closed_at"?: string | null,"closed_by"?: string | null,"closed_by_name"?: string | null,"closing_count"?: Json | null,"counted_card_paise"?: number | null,"counted_cash_paise"?: number | null,"counted_upi_paise"?: number | null,"device_id"?: string,"expected_cash_paise"?: number | null,"id"?: string,"note"?: string | null,"opened_at"?: string,"opened_by"?: string | null,"opened_by_name"?: string,"opening_cash_paise"?: number,"opening_count"?: Json | null,"org_id"?: string,"outlet_id"?: string,"synced_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "shifts_closed_by_fkey"
      columns: ["closed_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "shifts_opened_by_fkey"
      columns: ["opened_by"]
isOneToOne: false
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "shifts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "shifts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"sops": {
                  Row: {
                    "created_at": string,"id": string,"item_id": string | null,"material_id": string | null,"org_id": string,"steps": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"item_id"?: string | null,"material_id"?: string | null,"org_id": string,"steps": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"item_id"?: string | null,"material_id"?: string | null,"org_id"?: string,"steps"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "sops_item_id_org_id_fkey"
      columns: ["item_id","org_id"]
isOneToOne: false
      referencedRelation: "items"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "sops_material_id_org_id_fkey"
      columns: ["material_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "sops_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sops_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_pins": {
                  Row: {
                    "failed_attempts": number,"locked_until": string | null,"membership_id": string,"pin_hash": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "failed_attempts"?: number,"locked_until"?: string | null,"membership_id": string,"pin_hash": string,"updated_at"?: string
                  }
                  Update: {
                    "failed_attempts"?: number,"locked_until"?: string | null,"membership_id"?: string,"pin_hash"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_pins_membership_id_fkey"
      columns: ["membership_id"]
isOneToOne: true
      referencedRelation: "memberships"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "business_date": string,"client_id": string | null,"created_at": string,"created_by": string | null,"id": string,"kind": string,"order_id": string | null,"order_item_id": string | null,"org_id": string,"outlet_id": string,"production_id": string | null,"purchase_id": string | null,"qty": number,"raw_material_id": string,"reason": string | null,"transfer_id": string | null,"unit_cost_paise": number
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"client_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"order_id"?: string | null,"order_item_id"?: string | null,"org_id": string,"outlet_id": string,"production_id"?: string | null,"purchase_id"?: string | null,"qty": number,"raw_material_id": string,"reason"?: string | null,"transfer_id"?: string | null,"unit_cost_paise"?: number
                  }
                  Update: {
                    "business_date"?: string,"client_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"order_id"?: string | null,"order_item_id"?: string | null,"org_id"?: string,"outlet_id"?: string,"production_id"?: string | null,"purchase_id"?: string | null,"qty"?: number,"raw_material_id"?: string,"reason"?: string | null,"transfer_id"?: string | null,"unit_cost_paise"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_movements_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "stock_movements_purchase_id_org_id_fkey"
      columns: ["purchase_id","org_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_movements_raw_material_id_org_id_fkey"
      columns: ["raw_material_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"stock_order_lines": {
                  Row: {
                    "got_qty": number | null,"order_id": string,"org_id": string,"qty": number,"raw_material_id": string,"sent_qty": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "got_qty"?: number | null,"order_id": string,"org_id": string,"qty": number,"raw_material_id": string,"sent_qty"?: number | null
                  }
                  Update: {
                    "got_qty"?: number | null,"order_id"?: string,"org_id"?: string,"qty"?: number,"raw_material_id"?: string,"sent_qty"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_order_lines_order_id_org_id_fkey"
      columns: ["order_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_orders"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_order_lines_raw_material_id_org_id_fkey"
      columns: ["raw_material_id","org_id"]
isOneToOne: false
      referencedRelation: "raw_materials"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"stock_orders": {
                  Row: {
                    "accepted_by_name": string | null,"approved_at": string | null,"approved_by_name": string | null,"closed_at": string | null,"created_at": string,"from_outlet_id": string | null,"id": string,"note": string | null,"number": number,"org_id": string,"outlet_id": string,"placed_by": string | null,"placed_by_name": string,"purchase_id": string | null,"sent_at": string | null,"status": string,"transfer_id": string | null,"vendor_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_by_name"?: string | null,"approved_at"?: string | null,"approved_by_name"?: string | null,"closed_at"?: string | null,"created_at"?: string,"from_outlet_id"?: string | null,"id"?: string,"note"?: string | null,"number": number,"org_id": string,"outlet_id": string,"placed_by"?: string | null,"placed_by_name": string,"purchase_id"?: string | null,"sent_at"?: string | null,"status"?: string,"transfer_id"?: string | null,"vendor_id"?: string | null
                  }
                  Update: {
                    "accepted_by_name"?: string | null,"approved_at"?: string | null,"approved_by_name"?: string | null,"closed_at"?: string | null,"created_at"?: string,"from_outlet_id"?: string | null,"id"?: string,"note"?: string | null,"number"?: number,"org_id"?: string,"outlet_id"?: string,"placed_by"?: string | null,"placed_by_name"?: string,"purchase_id"?: string | null,"sent_at"?: string | null,"status"?: string,"transfer_id"?: string | null,"vendor_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_orders_from_outlet_id_org_id_fkey"
      columns: ["from_outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_orders_from_outlet_id_org_id_fkey"
      columns: ["from_outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "stock_orders_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_orders_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    },{
      foreignKeyName: "stock_orders_placed_by_fkey"
      columns: ["placed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_orders_purchase_id_org_id_fkey"
      columns: ["purchase_id","org_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "stock_orders_vendor_id_org_id_fkey"
      columns: ["vendor_id","org_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"subscription_periods": {
                  Row: {
                    "amount_paise": number,"created_at": string,"ends_on": string,"id": string,"method": string | null,"note": string | null,"org_id": string,"paid_on": string | null,"reference": string | null,"starts_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"created_at"?: string,"ends_on": string,"id"?: string,"method"?: string | null,"note"?: string | null,"org_id": string,"paid_on"?: string | null,"reference"?: string | null,"starts_on": string
                  }
                  Update: {
                    "amount_paise"?: number,"created_at"?: string,"ends_on"?: string,"id"?: string,"method"?: string | null,"note"?: string | null,"org_id"?: string,"paid_on"?: string | null,"reference"?: string | null,"starts_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscription_periods_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"summary_recipients": {
                  Row: {
                    "added_by": string | null,"address": string,"channel": string,"created_at": string,"id": string,"label": string | null,"org_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"address": string,"channel": string,"created_at"?: string,"id"?: string,"label"?: string | null,"org_id": string
                  }
                  Update: {
                    "added_by"?: string | null,"address"?: string,"channel"?: string,"created_at"?: string,"id"?: string,"label"?: string | null,"org_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "summary_recipients_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"summary_sends": {
                  Row: {
                    "business_date": string,"channel": string,"created_at": string,"error": string | null,"id": string,"org_id": string,"recipient_id": string | null,"sent_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_date": string,"channel": string,"created_at"?: string,"error"?: string | null,"id"?: string,"org_id": string,"recipient_id"?: string | null,"sent_at"?: string | null,"status": string
                  }
                  Update: {
                    "business_date"?: string,"channel"?: string,"created_at"?: string,"error"?: string | null,"id"?: string,"org_id"?: string,"recipient_id"?: string | null,"sent_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "summary_sends_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "summary_sends_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "summary_recipients"
      referencedColumns: ["id"]
    }
                  ]
                },"summary_settings": {
                  Row: {
                    "org_id": string,"send_hour": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "org_id": string,"send_hour"?: number,"updated_at"?: string
                  }
                  Update: {
                    "org_id"?: string,"send_hour"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "summary_settings_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"telegram_links": {
                  Row: {
                    "code": string,"created_by": string,"expires_at": string,"org_id": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_by": string,"expires_at": string,"org_id": string,"used_at"?: string | null
                  }
                  Update: {
                    "code"?: string,"created_by"?: string,"expires_at"?: string,"org_id"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "telegram_links_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                },"vendors": {
                  Row: {
                    "created_at": string,"gstin": string | null,"id": string,"is_active": boolean,"name": string,"note": string | null,"org_id": string,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"gstin"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"note"?: string | null,"org_id": string,"phone"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"gstin"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"note"?: string | null,"org_id"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendors_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "shift_summaries": {
                  Row: {
                    "advance_used_paise": number | null,"advances_received_paise": number | null,"bills": number | null,"business_date": string,"card_sales_paise": number | null,"cash_in_paise": number | null,"cash_out_paise": number | null,"cash_sales_paise": number | null,"closed_at": string | null,"closed_by_name": string | null,"closing_count": Json | null,"counted_card_paise": number | null,"counted_cash_paise": number | null,"counted_upi_paise": number | null,"device_code": string,"device_id": string,"device_label": string,"difference_paise": number | null,"drawer_expense_paise": number | null,"due_sales_paise": number | null,"dues_received_paise": number | null,"expected_card_paise": number | null,"expected_cash_paise": number | null,"expected_upi_paise": number | null,"id": string,"note": string | null,"online_sales_paise": number | null,"opened_at": string,"opened_by_name": string,"opening_cash_paise": number,"opening_count": Json | null,"org_id": string,"outlet_id": string,"receipts_card_paise": number | null,"receipts_cash_paise": number | null,"receipts_upi_paise": number | null,"refunds_paise": number | null,"sales_paise": number | null,"top_up_paise": number | null,"upi_sales_paise": number | null,"void_paise": number | null,"voids": number | null,"withdrawal_paise": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "shifts_device_id_org_id_fkey"
      columns: ["device_id","org_id"]
isOneToOne: false
      referencedRelation: "devices"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "shifts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "outlets"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "shifts_outlet_id_org_id_fkey"
      columns: ["outlet_id","org_id"]
isOneToOne: false
      referencedRelation: "stock_levels"
      referencedColumns: ["outlet_id","org_id"]
    }
                  ]
                },"stock_levels": {
                  Row: {
                    "cost_paise_per_unit": number,"is_low": boolean | null,"last_at": string | null,"low_stock_at": number,"name": string,"org_id": string,"outlet_id": string,"outlet_name": string,"qty": number | null,"raw_material_id": string,"unit": string,"value_paise": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "outlets_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "orgs"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_stock_order":
{ Args: { "p": Json,"p_device"?: string,"p_secret"?: string }; Returns: undefined
                           },
"activity_log":
{ Args: { "p_before"?: string,"p_limit"?: number,"p_org": string }; Returns: Json
                           },
"add_staff":
{ Args: { "p": Json }; Returns: string
                           },
"approve_stock_order":
{ Args: { "p_approve": boolean,"p_order": string,"p_reason"?: string }; Returns: undefined
                           },
"bulk_update_items":
{ Args: { "p": Json,"p_ids": (string)[],"p_org": string }; Returns: number
                           },
"cancel_stock_order":
{ Args: { "p_order": string }; Returns: undefined
                           },
"change_payments":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"claim_telegram_link":
{ Args: { "p_chat": string,"p_code": string,"p_label": string }; Returns: string
                           },
"closing_tracker":
{ Args: { "p_days"?: number,"p_org": string }; Returns: Json
                           },
"count_cups":
{ Args: { "p": Json,"p_device"?: string,"p_secret"?: string }; Returns: number
                           },
"counter_stock":
{ Args: { "p_device"?: string,"p_outlet": string,"p_secret"?: string }; Returns: Json
                           },
"create_pairing_code":
{ Args: { "p_label": string,"p_outlet_id": string }; Returns: Json
                           },
"create_telegram_link":
{ Args: { "p_org": string }; Returns: string
                           },
"cup_report":
{ Args: { "p_from": string,"p_outlet": string,"p_to": string }; Returns: Json
                           },
"customer_due":
{ Args: { "p_org": string,"p_phone": string }; Returns: Json
                           },
"customer_list":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_org": string,"p_search"?: string,"p_segment"?: string }; Returns: Json
                           },
"customer_lookup":
{ Args: { "p_org": string,"p_phone": string }; Returns: Json
                           },
"daily_snapshot":
{ Args: { "p_day": string,"p_org": string }; Returns: Json
                           },
"daily_summary":
{ Args: { "p_day": string,"p_org": string }; Returns: Json
                           },
"dashboard_range":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"device_last_bill_seq":
{ Args: { "p_device_id": string,"p_financial_year": string,"p_secret"?: string }; Returns: number
                           },
"device_last_kot_seq":
{ Args: { "p_business_date": string,"p_device_id": string,"p_secret"?: string }; Returns: number
                           },
"device_open_shift":
{ Args: { "p_device_id": string,"p_secret"?: string }; Returns: Json
                           },
"device_roster":
{ Args: { "p_device_id": string,"p_secret": string }; Returns: Json
                           },
"due_list":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_org": string,"p_search"?: string }; Returns: Json
                           },
"ebill_for":
{ Args: { "p_order": string }; Returns: Json
                           },
"ensure_personal_device":
{ Args: { "p_install_id"?: string,"p_label": string,"p_outlet_id": string }; Returns: Json
                           },
"feedback_for":
{ Args: { "p_order": string }; Returns: Json
                           },
"feedback_report":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"give_feedback":
{ Args: { "p_comment"?: string,"p_order": string,"p_rating": number }; Returns: boolean
                           },
"google_account_forget":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"google_account_get":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"google_account_save":
{ Args: { "p": Json }; Returns: undefined
                           },
"google_account_set_root":
{ Args: { "p_folder": string }; Returns: undefined
                           },
"hazri_link_get":
{ Args: { "p_org": string }; Returns: Json
                           },
"hazri_link_remove":
{ Args: { "p_org": string }; Returns: undefined
                           },
"hazri_link_save":
{ Args: { "p_key": string,"p_name": string,"p_org": string,"p_outlets": Json }; Returns: undefined
                           },
"health":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"hq_add_outlet":
{ Args: { "p": Json }; Returns: string
                           },
"hq_cafe":
{ Args: { "p_org": string }; Returns: Json
                           },
"hq_create_cafe":
{ Args: { "p": Json }; Returns: Json
                           },
"hq_delete_period":
{ Args: { "p_id": string,"p_org": string }; Returns: undefined
                           },
"hq_list_cafes":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"hq_owner":
{ Args: { "p_org": string }; Returns: Json
                           },
"hq_save_period":
{ Args: { "p": Json }; Returns: string
                           },
"hq_update_cafe":
{ Args: { "p": Json }; Returns: undefined
                           },
"item_profit":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"list_staff":
{ Args: { "p_org_id": string }; Returns: Json
                           },
"live_orders":
{ Args: { "p_org": string }; Returns: Json
                           },
"loyalty_activity":
{ Args: { "p_days": number,"p_org": string }; Returns: Json
                           },
"loyalty_add_stamp_point":
{ Args: { "p_kind": string,"p_label": string,"p_outlet": string }; Returns: Json
                           },
"loyalty_apply":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_begin_claim":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_card":
{ Args: { "p_slug": string }; Returns: Json
                           },
"loyalty_cardholders":
{ Args: { "p_limit": number,"p_offset": number,"p_org": string,"p_outlet"?: string,"p_search": string }; Returns: Json
                           },
"loyalty_display_code":
{ Args: { "p_point": string }; Returns: Json
                           },
"loyalty_display_secret":
{ Args: { "p_point": string }; Returns: string
                           },
"loyalty_open_intent":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_open_qr_intent":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_order_stamp":
{ Args: { "p_order": string,"p_outlet": string }; Returns: Json
                           },
"loyalty_pair_display":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_queue":
{ Args: { "p_org": string }; Returns: Json
                           },
"loyalty_redeem":
{ Args: { "p_code": string,"p_org": string,"p_outlet": string }; Returns: Json
                           },
"loyalty_reward_log":
{ Args: { "p_from": string,"p_org": string,"p_to": string }; Returns: Json
                           },
"loyalty_save_profile":
{ Args: { "p_name": string,"p_phone": string }; Returns: undefined
                           },
"loyalty_save_program":
{ Args: { "p_bill_match_minutes": number,"p_org": string,"p_rules": Json,"p_stamp_mode": string }; Returns: undefined
                           },
"loyalty_set_outlet_stamps":
{ Args: { "p_outlet": string,"p_stamps"?: number }; Returns: undefined
                           },
"loyalty_set_stamp_point_active":
{ Args: { "p_active": boolean,"p_point": string }; Returns: undefined
                           },
"loyalty_staff_for_stamp":
{ Args: { "p_stamp": string }; Returns: string
                           },
"loyalty_stamp_context":
{ Args: { "p_stamp": string }; Returns: Json
                           },
"loyalty_suggest":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_take_suggestion":
{ Args: { "p": Json }; Returns: Json
                           },
"loyalty_unpair_display":
{ Args: { "p_point": string }; Returns: undefined
                           },
"loyalty_unredeem":
{ Args: { "p_outlet": string,"p_reward": string }; Returns: undefined
                           },
"my_subscription":
{ Args: { "p_org": string }; Returns: Json
                           },
"outlet_accounts_export":
{ Args: { "p_outlet": string }; Returns: Json
                           },
"outlet_cups":
{ Args: { "p_device"?: string,"p_outlet": string,"p_secret"?: string }; Returns: Json
                           },
"outlet_live":
{ Args: { "p_device"?: string,"p_outlet": string,"p_secret"?: string }; Returns: Json
                           },
"outlet_sheet_export":
{ Args: { "p_outlet": string }; Returns: Json
                           },
"outlet_sops":
{ Args: { "p_device"?: string,"p_outlet": string,"p_secret"?: string }; Returns: Json
                           },
"outlet_status":
{ Args: { "p_org": string }; Returns: Json
                           },
"outlet_timings":
{ Args: { "p_from": string,"p_outlet": string,"p_to": string }; Returns: Json
                           },
"pair_device":
{ Args: { "p_code": string }; Returns: Json
                           },
"place_stock_order":
{ Args: { "p": Json }; Returns: Json
                           },
"platform_report":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"profit_and_loss":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"receive_stock_order":
{ Args: { "p": Json }; Returns: string
                           },
"record_production":
{ Args: { "p": Json }; Returns: string
                           },
"record_purchase":
{ Args: { "p": Json }; Returns: string
                           },
"record_receipt":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"record_shift":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"record_stock":
{ Args: { "p": Json }; Returns: number
                           },
"register_device":
{ Args: { "p_label": string,"p_outlet_id": string }; Returns: Json
                           },
"report_device_sync":
{ Args: { "p": Json,"p_device_id": string,"p_secret"?: string }; Returns: undefined
                           },
"report_extras":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"revoke_device":
{ Args: { "p_device_id": string }; Returns: undefined
                           },
"sales_report":
{ Args: { "p_from": string,"p_org": string,"p_outlet"?: string,"p_to": string }; Returns: Json
                           },
"sales_summary":
{ Args: { "p_day": string,"p_org": string,"p_outlet"?: string }; Returns: Json
                           },
"sales_targets_on":
{ Args: { "p_day": string,"p_org": string }; Returns: Json
                           },
"save_batch_recipe":
{ Args: { "p": Json }; Returns: number
                           },
"save_item":
{ Args: { "p": Json }; Returns: string
                           },
"save_modifier_group":
{ Args: { "p": Json }; Returns: string
                           },
"save_running_order":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"send_stock_order":
{ Args: { "p": Json }; Returns: undefined
                           },
"set_kot_status":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"set_outlet_lock":
{ Args: { "p_locked": boolean,"p_note"?: string,"p_outlet": string }; Returns: undefined
                           },
"set_staff_pin":
{ Args: { "p_membership_id": string,"p_pin": string }; Returns: undefined
                           },
"set_wake_target":
{ Args: { "p_key": string,"p_url": string }; Returns: undefined
                           },
"sheet_jobs":
{ Args: { "p_limit"?: number,"p_org"?: string }; Returns: {
              "accounts_spreadsheet_id": string,"customer_code": string,"folder_id": string,"org_id": string,"org_name": string,"outlet_code": string,"outlet_id": string,"outlet_name": string,"owner_emails": (string)[],"shared_with": (string)[],"spreadsheet_id": string
            }[]
                           },
"stock_count_days":
{ Args: { "p_from": string,"p_outlet": string,"p_to": string }; Returns: (string)[]
                           },
"stock_needs":
{ Args: { "p_outlet": string }; Returns: Json
                           },
"stock_report":
{ Args: { "p_from": string,"p_outlet": string,"p_to": string }; Returns: Json
                           },
"store_destinations":
{ Args: { "p_store": string }; Returns: Json
                           },
"store_running_low":
{ Args: { "p_store": string }; Returns: Json
                           },
"summary_due_orgs":
{ Args: Record<PropertyKey, never>; Returns: {
              "day_close_hour": number,"locked": boolean,"org_id": string,"org_name": string,"send_hour": number
            }[]
                           },
"transfer_stock":
{ Args: { "p": Json }; Returns: string
                           },
"update_staff":
{ Args: { "p": Json }; Returns: undefined
                           },
"upsert_order":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"verify_staff_pin":
{ Args: { "p_device_id": string,"p_membership_id": string,"p_pin": string,"p_secret": string }; Returns: Json
                           },
"void_order":
{ Args: { "p": Json,"p_secret"?: string }; Returns: Json
                           },
"waste_cups":
{ Args: { "p": Json,"p_device"?: string,"p_secret"?: string }; Returns: boolean
                           }
          }
          Enums: {
            "app_role": "owner"|"manager"|"cashier"|"captain"|"kitchen"|"loyalty_staff"|"store","food_type": "veg"|"nonveg"|"egg","kitchen_status": "new"|"preparing"|"ready"|"served","order_status": "paid"|"void","payment_mode": "cash"|"upi"|"card"|"due"|"advance"|"online"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "app_role": ["owner", "manager", "cashier", "captain", "kitchen", "loyalty_staff", "store"],"food_type": ["veg", "nonveg", "egg"],"kitchen_status": ["new", "preparing", "ready", "served"],"order_status": ["paid", "void"],"payment_mode": ["cash", "upi", "card", "due", "advance", "online"]
          }
        }
} as const
