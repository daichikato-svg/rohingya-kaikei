
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "accounting_transactions": {
                  Row: {
                    "activity_date": string,"amount": number,"category_id": string,"collection_member_id": string | null,"collection_request_id": string | null,"created_at": string,"created_by": string,"direction": Database["public"]['Enums']["txn_direction"],"expense_payment_id": string | null,"expense_request_id": string | null,"generation": number,"id": string,"idempotency_key": string,"income_record_id": string | null,"manual_expense_id": string | null,"reason": string | null,"reverses_id": string | null,"signed_amount": number,"source": Database["public"]['Enums']["txn_source"],"txn_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_date": string,"amount": number,"category_id": string,"collection_member_id"?: string | null,"collection_request_id"?: string | null,"created_at"?: string,"created_by": string,"direction": Database["public"]['Enums']["txn_direction"],"expense_payment_id"?: string | null,"expense_request_id"?: string | null,"generation"?: number,"id"?: string,"idempotency_key": string,"income_record_id"?: string | null,"manual_expense_id"?: string | null,"reason"?: string | null,"reverses_id"?: string | null,"signed_amount"?: never,"source": Database["public"]['Enums']["txn_source"],"txn_date": string
                  }
                  Update: {
                    "activity_date"?: string,"amount"?: number,"category_id"?: string,"collection_member_id"?: string | null,"collection_request_id"?: string | null,"created_at"?: string,"created_by"?: string,"direction"?: Database["public"]['Enums']["txn_direction"],"expense_payment_id"?: string | null,"expense_request_id"?: string | null,"generation"?: number,"id"?: string,"idempotency_key"?: string,"income_record_id"?: string | null,"manual_expense_id"?: string | null,"reason"?: string | null,"reverses_id"?: string | null,"signed_amount"?: never,"source"?: Database["public"]['Enums']["txn_source"],"txn_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_transactions_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_collection_member_id_fkey"
      columns: ["collection_member_id"]
isOneToOne: false
      referencedRelation: "collection_members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_collection_request_id_fkey"
      columns: ["collection_request_id"]
isOneToOne: false
      referencedRelation: "collection_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_expense_payment_id_fkey"
      columns: ["expense_payment_id"]
isOneToOne: false
      referencedRelation: "expense_payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_expense_request_id_fkey"
      columns: ["expense_request_id"]
isOneToOne: false
      referencedRelation: "expense_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_income_record_id_fkey"
      columns: ["income_record_id"]
isOneToOne: false
      referencedRelation: "income_records"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_manual_expense_id_fkey"
      columns: ["manual_expense_id"]
isOneToOne: false
      referencedRelation: "manual_expenses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounting_transactions_reverses_id_fkey"
      columns: ["reverses_id"]
isOneToOne: false
      referencedRelation: "accounting_transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"app_errors": {
                  Row: {
                    "acknowledged_at": string | null,"acknowledged_by": string | null,"code": string,"count": number,"digests": string[],"error_name": string,"first_seen_at": string,"id": string,"last_seen_at": string,"new_count": number,"path": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"code"?: string,"count"?: number,"digests"?: string[],"error_name": string,"first_seen_at"?: string,"id"?: string,"last_seen_at"?: string,"new_count"?: number,"path"?: string,"source": string
                  }
                  Update: {
                    "acknowledged_at"?: string | null,"acknowledged_by"?: string | null,"code"?: string,"count"?: number,"digests"?: string[],"error_name"?: string,"first_seen_at"?: string,"id"?: string,"last_seen_at"?: string,"new_count"?: number,"path"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_errors_acknowledged_by_fkey"
      columns: ["acknowledged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "allow_self_approval": boolean,"expense_deadline_months": number,"id": number,"receipt_retention_years": number,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_self_approval"?: boolean,"expense_deadline_months"?: number,"id"?: number,"receipt_retention_years"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "allow_self_approval"?: boolean,"expense_deadline_months"?: number,"id"?: number,"receipt_retention_years"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"id": number,"target_id": string | null,"target_table": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"id"?: never,"target_id"?: string | null,"target_table": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"id"?: never,"target_id"?: string | null,"target_table"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_accounts": {
                  Row: {
                    "account_last4": string,"ciphertext": string,"key_version": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_last4": string,"ciphertext": string,"key_version": number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account_last4"?: string,"ciphertext"?: string,"key_version"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_accounts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"kind": Database["public"]['Enums']["category_kind"],"name": string,"requires_project": boolean,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"kind": Database["public"]['Enums']["category_kind"],"name": string,"requires_project"?: boolean,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"kind"?: Database["public"]['Enums']["category_kind"],"name"?: string,"requires_project"?: boolean,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"collection_members": {
                  Row: {
                    "attachment_archived_at": string | null,"attachment_backed_up_at": string | null,"attachment_purged_at": string | null,"collection_request_id": string,"confirmed_at": string | null,"confirmed_by": string | null,"created_at": string,"id": string,"payment_method": Database["public"]['Enums']["payment_method"] | null,"report_attachment_path": string | null,"report_note": string | null,"reported_at": string | null,"reported_paid_on": string | null,"returned_reason": string | null,"status": Database["public"]['Enums']["collection_member_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attachment_archived_at"?: string | null,"attachment_backed_up_at"?: string | null,"attachment_purged_at"?: string | null,"collection_request_id": string,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"id"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"] | null,"report_attachment_path"?: string | null,"report_note"?: string | null,"reported_at"?: string | null,"reported_paid_on"?: string | null,"returned_reason"?: string | null,"status"?: Database["public"]['Enums']["collection_member_status"],"user_id": string
                  }
                  Update: {
                    "attachment_archived_at"?: string | null,"attachment_backed_up_at"?: string | null,"attachment_purged_at"?: string | null,"collection_request_id"?: string,"confirmed_at"?: string | null,"confirmed_by"?: string | null,"created_at"?: string,"id"?: string,"payment_method"?: Database["public"]['Enums']["payment_method"] | null,"report_attachment_path"?: string | null,"report_note"?: string | null,"reported_at"?: string | null,"reported_paid_on"?: string | null,"returned_reason"?: string | null,"status"?: Database["public"]['Enums']["collection_member_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "collection_members_collection_request_id_fkey"
      columns: ["collection_request_id"]
isOneToOne: false
      referencedRelation: "collection_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "collection_members_confirmed_by_fkey"
      columns: ["confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "collection_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"collection_requests": {
                  Row: {
                    "activity_date": string,"amount_per_person": number,"created_at": string,"created_by": string,"deleted_at": string | null,"id": string,"idempotency_key": string,"note": string | null,"purpose_id": string,"remit_to": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_date": string,"amount_per_person": number,"created_at"?: string,"created_by": string,"deleted_at"?: string | null,"id"?: string,"idempotency_key": string,"note"?: string | null,"purpose_id": string,"remit_to": string,"updated_at"?: string
                  }
                  Update: {
                    "activity_date"?: string,"amount_per_person"?: number,"created_at"?: string,"created_by"?: string,"deleted_at"?: string | null,"id"?: string,"idempotency_key"?: string,"note"?: string | null,"purpose_id"?: string,"remit_to"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "collection_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "collection_requests_purpose_id_fkey"
      columns: ["purpose_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"email_outbox": {
                  Row: {
                    "attempts": number,"claimed_at": string | null,"created_at": string,"id": string,"last_error": string | null,"payload": NonNullable<Json>,"sent_at": string | null,"status": string,"template": string,"to_address": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"sent_at"?: string | null,"status"?: string,"template": string,"to_address": string,"user_id"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"claimed_at"?: string | null,"created_at"?: string,"id"?: string,"last_error"?: string | null,"payload"?: NonNullable<Json>,"sent_at"?: string | null,"status"?: string,"template"?: string,"to_address"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "email_outbox_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_payments": {
                  Row: {
                    "amount": number,"created_at": string,"id": string,"idempotency_key": string,"paid_on": string,"recorded_by": string,"request_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: string,"idempotency_key": string,"paid_on": string,"recorded_by": string,"request_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"paid_on"?: string,"recorded_by"?: string,"request_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_payments_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_payments_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "expense_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_receipts": {
                  Row: {
                    "archived_at": string | null,"backed_up_at": string | null,"created_at": string,"id": string,"mime_type": string,"original_name": string,"purged_at": string | null,"removed_at": string | null,"request_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"backed_up_at"?: string | null,"created_at"?: string,"id"?: string,"mime_type": string,"original_name": string,"purged_at"?: string | null,"removed_at"?: string | null,"request_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string
                  }
                  Update: {
                    "archived_at"?: string | null,"backed_up_at"?: string | null,"created_at"?: string,"id"?: string,"mime_type"?: string,"original_name"?: string,"purged_at"?: string | null,"removed_at"?: string | null,"request_id"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_receipts_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "expense_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_receipts_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_request_revisions": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"request_id": string,"revision_no": number,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"id"?: string,"request_id": string,"revision_no": number,"snapshot": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"request_id"?: string,"revision_no"?: number,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_request_revisions_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_request_revisions_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "expense_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_requests": {
                  Row: {
                    "applicant_id": string,"approved_amount": number | null,"approved_at": string | null,"approved_by": string | null,"content": string | null,"created_at": string,"deleted_at": string | null,"expense_type_id": string,"id": string,"is_overdue": boolean,"is_self_approved": boolean,"last_submitted_at": string | null,"note": string | null,"project_name": string | null,"requested_amount": number | null,"status": Database["public"]['Enums']["expense_status"],"submitted_at": string | null,"updated_at": string,"used_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "applicant_id": string,"approved_amount"?: number | null,"approved_at"?: string | null,"approved_by"?: string | null,"content"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"expense_type_id": string,"id"?: string,"is_overdue"?: boolean,"is_self_approved"?: boolean,"last_submitted_at"?: string | null,"note"?: string | null,"project_name"?: string | null,"requested_amount"?: number | null,"status"?: Database["public"]['Enums']["expense_status"],"submitted_at"?: string | null,"updated_at"?: string,"used_on"?: string | null
                  }
                  Update: {
                    "applicant_id"?: string,"approved_amount"?: number | null,"approved_at"?: string | null,"approved_by"?: string | null,"content"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"expense_type_id"?: string,"id"?: string,"is_overdue"?: boolean,"is_self_approved"?: boolean,"last_submitted_at"?: string | null,"note"?: string | null,"project_name"?: string | null,"requested_amount"?: number | null,"status"?: Database["public"]['Enums']["expense_status"],"submitted_at"?: string | null,"updated_at"?: string,"used_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_requests_applicant_id_fkey"
      columns: ["applicant_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_requests_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_requests_expense_type_id_fkey"
      columns: ["expense_type_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_status_events": {
                  Row: {
                    "actor_id": string,"amount_after": number | null,"amount_before": number | null,"created_at": string,"from_status": Database["public"]['Enums']["expense_status"],"id": string,"reason": string | null,"request_id": string,"to_status": Database["public"]['Enums']["expense_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id": string,"amount_after"?: number | null,"amount_before"?: number | null,"created_at"?: string,"from_status": Database["public"]['Enums']["expense_status"],"id"?: string,"reason"?: string | null,"request_id": string,"to_status": Database["public"]['Enums']["expense_status"]
                  }
                  Update: {
                    "actor_id"?: string,"amount_after"?: number | null,"amount_before"?: number | null,"created_at"?: string,"from_status"?: Database["public"]['Enums']["expense_status"],"id"?: string,"reason"?: string | null,"request_id"?: string,"to_status"?: Database["public"]['Enums']["expense_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_status_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expense_status_events_request_id_fkey"
      columns: ["request_id"]
isOneToOne: false
      referencedRelation: "expense_requests"
      referencedColumns: ["id"]
    }
                  ]
                },"fiscal_year_rules": {
                  Row: {
                    "created_at": string,"created_by": string | null,"effective_from_year": number,"start_month": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from_year": number,"start_month": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from_year"?: number,"start_month"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "fiscal_year_rules_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"income_records": {
                  Row: {
                    "amount": number,"category_id": string,"created_at": string,"created_by": string,"id": string,"note": string | null,"received_on": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"category_id": string,"created_at"?: string,"created_by": string,"id"?: string,"note"?: string | null,"received_on": string,"title": string
                  }
                  Update: {
                    "amount"?: number,"category_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"note"?: string | null,"received_on"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "income_records_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "income_records_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"manual_expenses": {
                  Row: {
                    "amount": number,"category_id": string,"created_at": string,"created_by": string,"id": string,"note": string | null,"paid_on": string,"receipt_archived_at": string | null,"receipt_backed_up_at": string | null,"receipt_path": string | null,"receipt_purged_at": string | null,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"category_id": string,"created_at"?: string,"created_by": string,"id"?: string,"note"?: string | null,"paid_on": string,"receipt_archived_at"?: string | null,"receipt_backed_up_at"?: string | null,"receipt_path"?: string | null,"receipt_purged_at"?: string | null,"title": string
                  }
                  Update: {
                    "amount"?: number,"category_id"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"note"?: string | null,"paid_on"?: string,"receipt_archived_at"?: string | null,"receipt_backed_up_at"?: string | null,"receipt_path"?: string | null,"receipt_purged_at"?: string | null,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "manual_expenses_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "manual_expenses_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notices": {
                  Row: {
                    "author_id": string,"author_name": string,"body": string,"created_at": string,"deleted_at": string | null,"id": string,"importance": Database["public"]['Enums']["notice_importance"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"author_name": string,"body": string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"importance"?: Database["public"]['Enums']["notice_importance"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "author_id"?: string,"author_name"?: string,"body"?: string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"importance"?: Database["public"]['Enums']["notice_importance"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notices_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"link": string,"read_at": string | null,"title": string,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"link": string,"read_at"?: string | null,"title": string,"type": string,"user_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"link"?: string,"read_at"?: string | null,"title"?: string,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notify_email_changes": {
                  Row: {
                    "confirmed_at": string | null,"created_at": string,"expires_at": string,"id": string,"new_email": string,"token_hash": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "confirmed_at"?: string | null,"created_at"?: string,"expires_at": string,"id"?: string,"new_email": string,"token_hash": string,"user_id": string
                  }
                  Update: {
                    "confirmed_at"?: string | null,"created_at"?: string,"expires_at"?: string,"id"?: string,"new_email"?: string,"token_hash"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notify_email_changes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"opening_balances": {
                  Row: {
                    "amount": number,"fiscal_year": number,"note": string | null,"set_at": string,"set_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"fiscal_year": number,"note"?: string | null,"set_at"?: string,"set_by": string
                  }
                  Update: {
                    "amount"?: number,"fiscal_year"?: number,"note"?: string | null,"set_at"?: string,"set_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "opening_balances_set_by_fkey"
      columns: ["set_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "cohort": string | null,"created_at": string,"full_name": string,"grade": string | null,"id": string,"login_email": string,"notify_email": string | null,"status": Database["public"]['Enums']["member_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cohort"?: string | null,"created_at"?: string,"full_name": string,"grade"?: string | null,"id": string,"login_email": string,"notify_email"?: string | null,"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string
                  }
                  Update: {
                    "cohort"?: string | null,"created_at"?: string,"full_name"?: string,"grade"?: string | null,"id"?: string,"login_email"?: string,"notify_email"?: string | null,"status"?: Database["public"]['Enums']["member_status"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_roles": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "ack_app_errors":
{ Args: { "p_ids"?: (string)[] }; Returns: number
                           },
"approve_expense":
{ Args: { "p_amount": number,"p_id": string,"p_reason": string,"p_revision": number }; Returns: undefined
                           },
"approve_login_email_change":
{ Args: { "p_email": string,"p_user": string }; Returns: undefined
                           },
"assert_can_reset_mfa":
{ Args: { "p_user": string }; Returns: undefined
                           },
"can_add_receipt":
{ Args: { "p_actor": string,"p_request": string }; Returns: undefined
                           },
"can_attach_proof":
{ Args: { "p_actor": string,"p_id": string }; Returns: undefined
                           },
"can_treasury":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"change_approved_amount":
{ Args: { "p_amount": number,"p_id": string,"p_reason": string }; Returns: undefined
                           },
"claim_emails":
{ Args: { "p_limit": number }; Returns: {
              "attempts": number,
"claimed_at": string | null,
"created_at": string,
"id": string,
"last_error": string | null,
"payload": NonNullable<Json>,
"sent_at": string | null,
"status": string,
"template": string,
"to_address": string,
"user_id": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "email_outbox"
        isOneToOne: false
        isSetofReturn: true
      } },
"collection_stats":
{ Args: Record<PropertyKey, never>; Returns: {
              "activity_date": string,"amount_per_person": number,"confirmed_count": number,"confirmed_total": number,"created_at": string,"id": string,"planned_total": number,"purpose": string,"reported_count": number,"unpaid_count": number
            }[]
                           },
"confirm_collection_payment":
{ Args: { "p_id": string }; Returns: undefined
                           },
"confirm_notify_email_change":
{ Args: { "p_token_hash": string }; Returns: boolean
                           },
"correct_transaction":
{ Args: { "p_amount": number,"p_id": string,"p_reason": string }; Returns: undefined
                           },
"create_collection":
{ Args: { "p_amount": number,"p_date": string,"p_key": string,"p_note": string,"p_purpose": string,"p_remit_to": string,"p_users": (string)[] }; Returns: string
                           },
"create_manual_entry":
{ Args: { "p_amount": number,"p_category": string,"p_date": string,"p_direction": Database["public"]['Enums']["txn_direction"],"p_key": string,"p_note": string,"p_title": string }; Returns: string
                           },
"delete_collection":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_expense":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"delete_notice":
{ Args: { "p_id": string }; Returns: undefined
                           },
"expense_paid_totals":
{ Args: { "p_ids": (string)[] }; Returns: {
              "paid": number,"request_id": string
            }[]
                           },
"expense_payment_history":
{ Args: { "p_id": string }; Returns: {
              "amount": number,"created_at": string,"paid_on": string,"reason": string,"source": Database["public"]['Enums']["txn_source"]
            }[]
                           },
"finish_email":
{ Args: { "p_error": string,"p_id": string,"p_status": string }; Returns: undefined
                           },
"fiscal_year_end":
{ Args: { "p_year": number }; Returns: string
                           },
"fiscal_year_of":
{ Args: { "p_date": string }; Returns: number
                           },
"fiscal_year_start":
{ Args: { "p_year": number }; Returns: string
                           },
"has_aal2":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"is_active_member":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_live_collection":
{ Args: { "p_id": string }; Returns: boolean
                           },
"is_my_collection":
{ Args: { "p_id": string }; Returns: boolean
                           },
"is_my_expense":
{ Args: { "p_id": string }; Returns: boolean
                           },
"is_registered_file":
{ Args: { "p_kind": string,"p_path": string }; Returns: boolean
                           },
"is_submitted_expense":
{ Args: { "p_id": string }; Returns: boolean
                           },
"is_treasurer":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"list_app_errors":
{ Args: Record<PropertyKey, never>; Returns: {
              "acknowledged_at": string,"code": string,"count": number,"digests": (string)[],"error_name": string,"first_seen_at": string,"id": string,"last_seen_at": string,"new_count": number,"path": string,"source": string
            }[]
                           },
"list_archivable_images":
{ Args: Record<PropertyKey, never>; Returns: {
              "base_date": string,"bucket": string,"kind": string,"label": string,"path": string
            }[]
                           },
"list_expired_images":
{ Args: Record<PropertyKey, never>; Returns: {
              "base_date": string,"bucket": string,"kind": string,"label": string,"path": string
            }[]
                           },
"list_failed_emails":
{ Args: Record<PropertyKey, never>; Returns: {
              "attempts": number,"created_at": string,"id": string,"last_error": string,"member_name": string,"title": string,"user_id": string
            }[]
                           },
"list_unregistered_files":
{ Args: Record<PropertyKey, never>; Returns: {
              "bucket": string,"path": string,"uploaded_at": string
            }[]
                           },
"log_login":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"log_mfa_change":
{ Args: { "p_actor": string,"p_kind": string,"p_user": string }; Returns: undefined
                           },
"log_unregistered_files_purged":
{ Args: { "p_count": number }; Returns: undefined
                           },
"mark_images_archived":
{ Args: { "p_paths": (string)[] }; Returns: number
                           },
"mark_images_backed_up":
{ Args: { "p_paths": (string)[] }; Returns: number
                           },
"mark_images_purged":
{ Args: { "p_paths": (string)[] }; Returns: number
                           },
"mark_notifications_read":
{ Args: { "p_id"?: string }; Returns: undefined
                           },
"note_mfa_attempt":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"note_upload_request":
{ Args: { "p_actor": string }; Returns: undefined
                           },
"purge_old_app_errors":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_old_emails":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"purge_old_notifications":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"record_app_error":
{ Args: { "p_code"?: string,"p_digest"?: string,"p_name": string,"p_path"?: string,"p_source": string }; Returns: undefined
                           },
"record_expense_payment":
{ Args: { "p_amount": number,"p_id": string,"p_key": string,"p_paid_on": string }; Returns: undefined
                           },
"register_manual_receipt":
{ Args: { "p_actor": string,"p_id": string,"p_path": string }; Returns: undefined
                           },
"register_proof":
{ Args: { "p_actor": string,"p_id": string,"p_path": string }; Returns: string
                           },
"register_receipt":
{ Args: { "p_actor": string,"p_mime": string,"p_name": string,"p_path": string,"p_request": string,"p_size": number }; Returns: string
                           },
"remove_receipt":
{ Args: { "p_id": string }; Returns: undefined
                           },
"report_collection_payment":
{ Args: { "p_id": string,"p_method": Database["public"]['Enums']["payment_method"],"p_note": string,"p_paid_on": string }; Returns: undefined
                           },
"report_details":
{ Args: { "p_basis": string,"p_from_month": string,"p_to_month": string }; Returns: Json
                           },
"report_summary":
{ Args: { "p_basis": string,"p_from_month": string,"p_to_month": string }; Returns: Json
                           },
"report_yearly":
{ Args: { "p_basis": string,"p_last_year": number,"p_years": number }; Returns: Json
                           },
"request_notify_email_change":
{ Args: { "p_actor": string,"p_email": string,"p_token_hash": string }; Returns: undefined
                           },
"reset_my_notify_email":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"return_collection_payment":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"return_expense":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"reveal_bank_account":
{ Args: { "p_user": string }; Returns: {
              "ciphertext": string,"key_version": number
            }[]
                           },
"reverse_transaction":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"review_expense":
{ Args: { "p_id": string }; Returns: undefined
                           },
"save_category":
{ Args: { "p_id": string,"p_is_active": boolean,"p_kind": Database["public"]['Enums']["category_kind"],"p_name": string,"p_requires_project": boolean }; Returns: undefined
                           },
"save_expense":
{ Args: { "p_amount": number,"p_content": string,"p_id": string,"p_note": string,"p_project": string,"p_type": string,"p_used_on": string }; Returns: string
                           },
"save_my_bank_account":
{ Args: { "p_ciphertext": string,"p_key_version": number,"p_last4": string }; Returns: undefined
                           },
"save_notice":
{ Args: { "p_body": string,"p_id": string,"p_importance": Database["public"]['Enums']["notice_importance"],"p_title": string }; Returns: string
                           },
"set_member_notify_email":
{ Args: { "p_email": string,"p_user": string }; Returns: undefined
                           },
"set_member_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user": string }; Returns: undefined
                           },
"set_member_status":
{ Args: { "p_status": Database["public"]['Enums']["member_status"],"p_user": string }; Returns: undefined
                           },
"set_opening_balance":
{ Args: { "p_amount": number,"p_note": string,"p_year": number }; Returns: undefined
                           },
"submit_expense":
{ Args: { "p_id": string }; Returns: undefined
                           },
"update_collection":
{ Args: { "p_amount": number,"p_date": string,"p_id": string,"p_note": string,"p_purpose": string,"p_remit_to": string,"p_users": (string)[] }; Returns: undefined
                           },
"update_my_profile":
{ Args: { "p_cohort": string,"p_full_name": string,"p_grade": string }; Returns: undefined
                           },
"update_settings":
{ Args: { "p_allow_self_approval": boolean,"p_start_month": number }; Returns: undefined
                           },
"withdraw_expense":
{ Args: { "p_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "app_role": "member"|"treasurer"|"admin","category_kind": "expense_type"|"income"|"manual_expense"|"collection_purpose","collection_member_status": "unpaid"|"reported"|"confirmed","expense_status": "draft"|"submitted"|"reviewing"|"approved"|"paid"|"returned"|"withdrawn","member_status": "active"|"suspended"|"withdrawn","notice_importance": "normal"|"important","payment_method": "bank"|"cash"|"app","txn_direction": "income"|"expense","txn_source": "manual_income"|"collection"|"expense_payment"|"manual_expense"|"reversal"|"correction"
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
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "app_role": ["member", "treasurer", "admin"],"category_kind": ["expense_type", "income", "manual_expense", "collection_purpose"],"collection_member_status": ["unpaid", "reported", "confirmed"],"expense_status": ["draft", "submitted", "reviewing", "approved", "paid", "returned", "withdrawn"],"member_status": ["active", "suspended", "withdrawn"],"notice_importance": ["normal", "important"],"payment_method": ["bank", "cash", "app"],"txn_direction": ["income", "expense"],"txn_source": ["manual_income", "collection", "expense_payment", "manual_expense", "reversal", "correction"]
          }
        }
} as const
