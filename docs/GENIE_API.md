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

The response is Server-Sent Events. Safe event types include `message_start`, `text_delta`, `tool_call`, `tool_result`, `cart_updated`, `order_preview`, `confirmation_required`, `high_value_confirmation_required`, `order_placed`, `error`, `usage` and `message_end`.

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

Reuse the original clientMessageId when retrying a disconnected request. A completed duplicate replays assistant text without executing tools again. For full state, retrieve the conversation and inspect the assistant message's structuredEvents. Pending stage and expiry are public. Confirmation IDs, challenge IDs, private snapshots and hashes are excluded.

A concurrent turn can return a CONCURRENT_TURN event. Check the SSE error event even on HTTP 200. Only order_placed is authoritative for a successful checkout. Each new approval, including a second high-value approval, needs a distinct clientMessageId. A non-approval message retires any pending preview.

## Browser approval binding

The browser sends the public previewVersion UUID as an optional extra field on chat approval turns. A button first calls /api/genie/confirm and then submits its yes message with the same clientMessageId and previewVersion. After claiming the turn, Genie rejects a version mismatch with PREVIEW_STALE. Typed chat clients can also supply the version. Legacy clients may omit it.

Conversation responses expose pendingCartVersion, pendingProfileVersion and turnInProgress. A null revision or a mismatch requires a fresh preview in the browser. These revisions have no authorization power. The external MCP contract is unchanged.
