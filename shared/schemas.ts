import { z } from 'zod';
import {
  ACTOR_TYPES,
  API_ERROR_CODES,
  DELIVERY_ISSUE_TYPES,
  ORDER_ACTIONS,
  ORDER_ITEM_STATUSES,
  PAYMENT_STATUSES,
  PROCESSING_STATUSES,
} from './statuses.js';

// ---------------------------------------------------------------------------
// Входящие параметры и тела запросов REST API v1
// ---------------------------------------------------------------------------

export const ordersListQuerySchema = z.object({
  processingStatus: z.enum(PROCESSING_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  search: z.string().trim().max(200).optional(),
});

export type OrdersListQuery = z.infer<typeof ordersListQuerySchema>;

export const lineNumberParamSchema = z.coerce
  .number({ invalid_type_error: 'Номер позиции должен быть числом' })
  .int('Номер позиции должен быть целым числом')
  .positive('Номер позиции должен быть положительным числом');

export const invoiceQuerySchema = z.object({
  disposition: z.enum(['attachment', 'inline']).default('attachment'),
});

export const orderActionRequestSchema = z
  .object({
    action: z.enum(ORDER_ACTIONS, {
      errorMap: () => ({ message: 'Неизвестное действие по заявке' }),
    }),
    expectedVersion: z
      .number({ invalid_type_error: 'Поле expectedVersion должно быть числом' })
      .int('Поле expectedVersion должно быть целым числом')
      .positive('Поле expectedVersion должно быть больше 0'),
    comment: z
      .string()
      .trim()
      .max(1000, 'Комментарий не должен превышать 1000 символов')
      .optional(),
    paymentRef: z
      .string()
      .trim()
      .max(200, 'Номер платёжного поручения не должен превышать 200 символов')
      .optional(),
    issueType: z.enum(DELIVERY_ISSUE_TYPES).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'answer_clarification') {
      if (!val.comment || val.comment.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['comment'],
          message: 'Укажите ответ на вопрос менеджера',
        });
      }
    }
    if (val.action === 'report_delivery_issue') {
      if (!val.issueType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['issueType'],
          message: 'Выберите тип расхождения при приёмке',
        });
      }
      if (!val.comment || val.comment.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['comment'],
          message: 'Опишите обнаруженную проблему при приёмке',
        });
      }
    }
  });

export type OrderActionRequest = z.infer<typeof orderActionRequestSchema>;

export const patchOrderItemRequestSchema = z.object({
  operation: z.enum(['exclude', 'restore'], {
    errorMap: () => ({ message: 'Допустимые операции: exclude или restore' }),
  }),
  expectedVersion: z
    .number({ invalid_type_error: 'Поле expectedVersion должно быть числом' })
    .int('Поле expectedVersion должно быть целым числом')
    .positive('Поле expectedVersion должно быть больше 0'),
});

export type PatchOrderItemRequest = z.infer<typeof patchOrderItemRequestSchema>;

export const addCommentRequestSchema = z.object({
  text: z
    .string({ required_error: 'Введите текст комментария' })
    .trim()
    .min(1, 'Комментарий не может быть пустым')
    .max(1000, 'Комментарий не должен превышать 1000 символов'),
  expectedVersion: z
    .number({ invalid_type_error: 'Поле expectedVersion должно быть числом' })
    .int('Поле expectedVersion должно быть целым числом')
    .positive('Поле expectedVersion должно быть больше 0'),
});

export type AddCommentRequest = z.infer<typeof addCommentRequestSchema>;

// ---------------------------------------------------------------------------
// DTO ответов API и единый конверт ошибок
// ---------------------------------------------------------------------------

export const organizationDtoSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  inn: z.string(),
  kpp: z.string(),
  address: z.string(),
  email: z.string(),
  isFictional: z.boolean(),
  note: z.string().nullable(),
});

export type OrganizationDto = z.infer<typeof organizationDtoSchema>;

export const orderItemDtoSchema = z.object({
  id: z.string().uuid(),
  lineNumber: z.number().int().positive(),
  clientName: z.string(),
  supplierName: z.string().nullable(),
  supplierSku: z.string().nullable(),
  quantity: z.number().int().positive(),
  unit: z.string(),
  unitPriceKopecks: z.number().int().nonnegative().nullable(),
  lineTotalKopecks: z.number().int().nonnegative().nullable(),
  shippingEta: z.string().nullable(),
  status: z.enum(ORDER_ITEM_STATUSES),
  previousStatus: z.enum(['pending', 'matched', 'unavailable']).nullable(),
  itemNote: z.string().nullable(),
  canExclude: z.boolean(),
  canRestore: z.boolean(),
});

export type OrderItemDto = z.infer<typeof orderItemDtoSchema>;

export const invoiceDtoSchema = z.object({
  id: z.string().uuid(),
  number: z.string(),
  filename: z.string(),
  downloadUrl: z.string(),
  inlineUrl: z.string(),
  amountKopecks: z.number().int().nonnegative(),
  includedItemsCount: z.number().int().nonnegative(),
  isTraining: z.boolean(),
  note: z.string().nullable(),
  issuedAt: z.string(),
  isStale: z.boolean(),
});

export type InvoiceDto = z.infer<typeof invoiceDtoSchema>;

export const orderEventDtoSchema = z.object({
  id: z.string().uuid(),
  actorType: z.enum(ACTOR_TYPES),
  eventType: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  createdAt: z.string(),
});

export type OrderEventDto = z.infer<typeof orderEventDtoSchema>;

export const orderDetailDtoSchema = z.object({
  id: z.string().uuid(),
  number: z.string(),
  isModified: z.boolean(),
  isReferenceDemo: z.boolean(),
  scenarioTitle: z.string(),
  supplierName: z.string(),
  payer: organizationDtoSchema,
  processingStatus: z.enum(PROCESSING_STATUSES),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  currency: z.literal('RUB'),
  totalKopecks: z.number().int().nonnegative(),
  paidKopecks: z.number().int().nonnegative(),
  remainingKopecks: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  processedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  unavailableCount: z.number().int().nonnegative(),
  excludedCount: z.number().int().nonnegative(),
  matchedQuantityTotal: z.number().int().nonnegative(),
  pendingQuantityTotal: z.number().int().nonnegative(),
  shippingSummary: z.string(),
  isPreliminaryTotal: z.boolean(),
  processingNote: z.string().nullable(),
  clarificationQuestion: z.string().nullable(),
  resolutionNote: z.string().nullable(),
  vatNote: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
  invoice: invoiceDtoSchema.nullable(),
  items: z.array(orderItemDtoSchema),
  events: z.array(orderEventDtoSchema),
  allowedActions: z.array(z.enum(ORDER_ACTIONS)),
  canEditItems: z.boolean(),
  canComment: z.boolean(),
  hasCancelRequest: z.boolean(),
});

export type OrderDetailDto = z.infer<typeof orderDetailDtoSchema>;

export const orderSummaryDtoSchema = z.object({
  id: z.string().uuid(),
  number: z.string(),
  isModified: z.boolean(),
  isReferenceDemo: z.boolean(),
  scenarioTitle: z.string(),
  supplierName: z.string(),
  processingStatus: z.enum(PROCESSING_STATUSES),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  currency: z.literal('RUB'),
  totalKopecks: z.number().int().nonnegative(),
  paidKopecks: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  processedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  unavailableCount: z.number().int().nonnegative(),
  excludedCount: z.number().int().nonnegative(),
  isPreliminaryTotal: z.boolean(),
  hasInvoice: z.boolean(),
  invoiceIsStale: z.boolean(),
  hasCancelRequest: z.boolean(),
  updatedAt: z.string(),
  createdAt: z.string(),
});

export type OrderSummaryDto = z.infer<typeof orderSummaryDtoSchema>;

export const ordersListResponseSchema = z.object({
  organization: organizationDtoSchema,
  orders: z.array(orderSummaryDtoSchema),
  hasModifiedOrders: z.boolean(),
});

export type OrdersListResponse = z.infer<typeof ordersListResponseSchema>;

export const orderDetailResponseSchema = z.object({
  order: orderDetailDtoSchema,
});

export type OrderDetailResponse = z.infer<typeof orderDetailResponseSchema>;

export const resetAllResponseSchema = z.object({
  resetCount: z.number().int().nonnegative(),
  orders: z.array(orderSummaryDtoSchema),
});

export type ResetAllResponse = z.infer<typeof resetAllResponseSchema>;

export const apiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ApiErrorEnvelope = z.infer<typeof apiErrorEnvelopeSchema>;
