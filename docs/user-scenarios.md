# Статусная модель и демо-сценарии: b2b-order-portal-demo

Обработка заявки и оплата разнесены на **две независимые оси**, потому что в B2B-комплектации счёт может выставляться предварительно на часть подобранных позиций (как в заявке `№ 853933`), банковские переводы идут с задержкой, а при приёмке возможны расхождения.

## 1. Ось 1 — Статус обработки заявки (`processing_status`, 11 состояний)

```mermaid
stateDiagram-v2
    [*] --> received

    state "Принята (received)" as received
    state "Идёт подбор (matching)" as matching
    state "Требуется уточнение (clarification_needed)" as clarification_needed
    state "Частично подобрана (partial_quote)" as partial_quote
    state "Предложение готово (quote_ready)" as quote_ready
    state "Согласована (confirmed)" as confirmed
    state "В отгрузке (in_delivery)" as in_delivery
    state "Проблема при приёмке (delivery_issue)" as delivery_issue
    state "Выполнена (completed)" as completed
    state "Закрыта с расхождением (closed_with_issue)" as closed_with_issue
    state "Отменена (cancelled)" as cancelled

    received --> matching : Начат подбор [поставщик]
    matching --> clarification_needed : Вопрос по аналогу [поставщик]
    matching --> partial_quote : Оценена часть позиций [поставщик]
    matching --> quote_ready : Оценены все позиции [поставщик]

    clarification_needed --> matching : Ответ покупателя (answer_clarification)
    clarification_needed --> quote_ready : Исключена unavailable-строка
    clarification_needed --> partial_quote : Исключена unavailable, остались matched и pending

    partial_quote --> quote_ready : Исключены все pending-строки
    partial_quote --> matching : Исключены все matched-строки
    partial_quote --> confirmed : Частичное согласование (pending -> excluded)

    quote_ready --> partial_quote : Возвращена pending-строка (restore)
    quote_ready --> clarification_needed : Возвращена unavailable-строка (restore)
    quote_ready --> confirmed : Согласование покупателем (confirm_order)

    confirmed --> in_delivery : Отгрузка со склада [поставщик]

    in_delivery --> completed : Подтверждение приёмки (confirm_delivery)
    in_delivery --> delivery_issue : Проблема при приёмке (report_delivery_issue)

    delivery_issue --> completed : Проблема решена (confirm_delivery)
    delivery_issue --> closed_with_issue : Закрытие по акту ТОРГ-2 [поставщик]

    received --> cancelled : Отмена до оплаты (cancel_order)
    matching --> cancelled : Отмена до оплаты (cancel_order)
    clarification_needed --> cancelled : Отмена до оплаты (cancel_order)
    partial_quote --> cancelled : Отмена до оплаты (cancel_order)
    quote_ready --> cancelled : Отмена до оплаты (cancel_order)
    confirmed --> cancelled : Отмена до оплаты (cancel_order)

    completed --> [*]
    closed_with_issue --> [*]
    cancelled --> [*]
```

## 2. Ось 2 — Статус оплаты (`payment_status`, 5 состояний)

```mermaid
stateDiagram-v2
    [*] --> not_invoiced

    state "Счёт не выставлен (not_invoiced)" as not_invoiced
    state "Ожидает оплаты (unpaid)" as unpaid
    state "Оплата проверяется (payment_reported)" as payment_reported
    state "Частично оплачено (partially_paid)" as partially_paid
    state "Оплачено (paid)" as paid

    not_invoiced --> unpaid : Выставлен счёт [поставщик]
    unpaid --> payment_reported : Покупатель сообщил об оплате (report_payment)
    payment_reported --> partially_paid : Зачислена часть суммы [банк]
    payment_reported --> paid : Зачислена полная сумма [банк]
    payment_reported --> unpaid : Платёж не подтверждён [банк]
    unpaid --> partially_paid : Зачислен аванс [банк]
    unpaid --> paid : Зачислена полная оплата [банк]
    partially_paid --> payment_reported : Покупатель сообщил о доплате (report_payment)
    partially_paid --> paid : Зачислена доплата до 100% [банк]
```

**Ключевые кросс-правила (`server/domain/fsm.ts`):**
- Исключать/возвращать строки можно только до согласования и до оплаты (`not_invoiced`, `unpaid`); нельзя исключить последнюю активную строку (`422`).
- Если состав подобранных позиций изменился и сумма разошлась со счётом (`invoice.isStale`), действие `report_payment` блокируется (`422`) до перевыставления счёта.
- Прямая отмена (`cancel_order`) разрешена только при `not_invoiced` или `unpaid` до отгрузки; после уведомления об оплате (`payment_reported`), частичной/полной оплаты или начала доставки вместо неё доступен однократный `request_cancel` («Запросить отмену у менеджера»).

---

## 3. Девять демо-заявок в `db/seed.sql`

| № заявки | Статус обработки | Статус оплаты | Что можно проверить |
| --- | --- | --- | --- |
| **`853933`** *(главная `/`)* | `partial_quote` (9/10) | `unpaid` | Учебная заявка ТЗ (`131 786,00 ₽`), PDF `DEMO-853933`, исключение/возврат строк, `isStale`, частичное согласование, оплата, отмена, сброс |
| `853945` | `matching` (0/3) | `not_invoiced` | Ранний этап без счёта, комментарий, отмена |
| `853940` | `clarification_needed` (3/4) | `not_invoiced` | Ответ на вопрос менеджера (`→ matching`) или исключение `unavailable`-строки №4 (`→ quote_ready`) |
| `853918` | `quote_ready` (5/5) | `unpaid` | Согласование готового предложения (`→ confirmed`), оплата, отмена |
| `853890` | `confirmed` (4/4) | `partially_paid` | Замороженный состав, остаток к доплате, «Сообщить о доплате», «Запросить отмену у менеджера» |
| `853874` | `in_delivery` (4/4) | `paid` | Подтверждение получения (`→ completed`) или фиксация проблемы (`→ delivery_issue → completed`) |
| `853812` | `completed` (3/3) | `paid` | Выполненная архивная заявка (только чтение) |
| `853780` | `closed_with_issue` (3/3) | `paid` | Архивное закрытие с расхождением по акту ТОРГ-2 |
| `853799` | `cancelled` (0/2) | `not_invoiced` | Архивная отмена с причиной в истории |

*(Статус `received` присутствует в схеме и FSM, но не вынесен отдельной заявкой; состояния `delivery_issue` и `payment_reported` достигаются действиями пользователя на `853874`, `853933`, `853918` и `853890`.)*
