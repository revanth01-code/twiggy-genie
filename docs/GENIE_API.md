# Genie API

All endpoints require a valid bearer token.

## Create conversation

`POST /api/genie/conversations`

Request body: `{}` or no body.

## List conversations

`GET /api/genie/conversations?page=1&limit=20`

## Get conversation

`GET /api/genie/conversations/:conversationId`

## Delete conversation

`DELETE /api/genie/conversations/:conversationId`

## Chat streaming

`POST /api/genie/chat`

```json
{
  "conversationId": "uuid",
  "message": "Find spicy vegetarian food under 300 rupees",
  "clientMessageId": "client-turn-id"
}
```

The response is Server-Sent Events. Safe event types include `recommendations`, `message_start`, `text_delta`, `tool_call`, `tool_result`, `cart_updated`, `order_preview`, `confirmation_required`, `high_value_confirmation_required`, `order_placed`, `error`, `usage` and `message_end`.

Confirmation IDs and bearer tokens are never emitted. `confirmation_required.previewVersion` is an opaque server preview identifier.

## Explicit preview confirmation

`POST /api/genie/confirm`

```json
{
  "conversationId": "uuid",
  "previewVersion": "opaque-preview-version",
  "clientMessageId": "confirm-client-id"
}
```

This endpoint validates the exact pending preview. The subsequent chat message must still be an explicit approval such as `yes`.

## Recovery and retries

Reuse the original clientMessageId when retrying a disconnected request. If no exact persisted reply exists, including older unlinked history, TURN_UNRESOLVED requires a state refresh. Never retry a write under a new key automatically. A completed duplicate replays assistant text without executing tools again. For full state, retrieve the conversation and inspect the assistant message's structuredEvents. Pending stage and expiry are public. Confirmation IDs, challenge IDs, private snapshots and hashes are excluded.

A concurrent turn can return a CONCURRENT_TURN event. Check the SSE error event even on HTTP 200. Only order_placed is authoritative for a successful checkout. Each new approval, including a second high-value approval, needs a distinct clientMessageId. A non-approval message retires any pending preview.

## Browser approval binding

The browser sends the public previewVersion UUID as an optional extra field on chat approval turns. A button first calls /api/genie/confirm and then submits its yes message with the same clientMessageId and previewVersion. After claiming the turn, Genie rejects a version mismatch with PREVIEW_STALE. Typed chat clients can also supply the version. Legacy clients may omit it.

Conversation responses expose pendingCartVersion, pendingProfileVersion and turnInProgress. A null revision or a mismatch requires a fresh preview in the browser. These revisions have no authorization power. The external MCP contract is unchanged.

## Order events and additive Genie metadata

GET /api/orders/{orderId}/events requires the same bearer authentication as order detail. The UUID and ownership are checked before streaming. Missing authentication returns 401 and foreign orders return 404. Each order_status event has a history-length ID and data containing id, status, totalPaise, estimatedEtaMinutes and statusHistory entries with status and transitionAt. The initial snapshot can already be terminal. Reconnect by issuing another authenticated GET. DELIVERED and CANCELLED close the stream.

The chat stream can include order_tracked with a minimal order, alongside the existing order_placed. Search tool_call data may include normalized arguments. Tool results can include elapsedMs, total and resultIds. Errors can include providerStatus, quota and retryableRead. A pre-stream HTTP 429 reports local concurrency. A streamed GENIE_RATE_LIMITED with providerStatus 429 reports the provider response. No mutation should be replayed automatically. Assumptions appear in assistant text while the original input remains in the user message.

## Phase 9 recommendation selection

A recommendations event belongs to the persisted assistant message. Its source is the originating clientMessageId. Data includes filters, explicit constraints and ordered items with id, name, restaurantId, restaurantName, pricePaise and estimatedEtaMinutes. The same shared schema validates live and stored frames. An empty list resets the previous choices.

POST /api/genie/chat accepts optional selection containing source and dishId. Send message `Select D1431` for a card with that ID, using a new clientMessageId and the original conversationId. Neither price nor a confirmation token is accepted in selection. The server rejects mismatched, foreign or superseded references, reads the current menu and delegates validation to commerce. Checkout still requires the existing preview and approval protocol. A plain view_cart tool result no longer emits cart_updated. The usage event includes inferenceRequests. Optional error category is limited to recognized provider labels.
