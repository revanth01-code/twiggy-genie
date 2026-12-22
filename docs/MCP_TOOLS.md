# MCP Tools

The MCP endpoint is `POST /mcp` using authenticated Streamable HTTP. MCP requests require `Authorization: Bearer <evaluation-or-user-token>`.

## Mandatory tools

### search_restaurants
- **Description:** Search actual eligible restaurants and dishes.
- **Input:** optional `city`, `query`, `cuisine`, `diet`, `max_price` in INR, `min_rating`, `max_eta`, spice range, `excluded_allergens`, `open_only`, `page`, `limit`, `sort`.
- **Output:** paginated restaurant summaries with paise, distance, eligible dish count and ETA.

### get_menu
- **Description:** Retrieve a restaurant menu by ID such as `R001`.
- **Input:** `restaurant_id`; optional query, diet, allergens, rupee price, ETA, spice and rating filters.
- **Output:** restaurant and structured dish data with `eligibility` and `ineligibleReasons`.

### add_to_cart
- **Description:** Add an existing dish or increment quantity.
- **Input:** `dish_id`, quantity 1–20.
- **Output:** authoritative cart state.
- **Safety:** diet, allergens, budget, city, availability and single-restaurant cardinality are enforced.

### view_cart
- **Description:** View the authenticated user's cart.
- **Input:** empty object.
- **Output:** cart version, restaurant, items, paise totals, ETA, effective budget and constraints.

### preview_order
- **Description:** Generate an expiring order confirmation without placing an order.
- **Input:** empty object or `high_value_challenge_id`.
- **Output:** `confirmation_id`, exact preview and expiry. Confirmation secrets are not returned as logs or hashes.

### place_order
- **Description:** Place or replay an order with a valid preview-issued confirmation.
- **Input:** `confirmation_id`.
- **Output:** created order, replayed order, or a high-value challenge result. It never performs the second preview stage automatically.

### track_order
- **Description:** Track an owned order.
- **Input:** `order_id`.
- **Output:** status snapshots, history and timestamps.

### cancel_order
- **Description:** Cancel an owned cancellable order.
- **Input:** `order_id`, optional `reason`.
- **Output:** cancelled or current order state.

## Supplementary tools

### update_cart
Strict operations:

- `{"operation":"set_quantity","dish_id":"D0001","quantity":2}`
- `{"operation":"remove","dish_id":"D0001"}`
- `{"operation":"swap","old_dish_id":"D0001","new_dish_id":"D0003","quantity":1}`
- `{"operation":"clear"}`

### set_order_constraints
- **Input:** optional `diet`, `excluded_allergens`, `max_total` in INR, `max_eta`, spice range.
- **Safety:** cannot weaken saved diet or allergens or raise the saved budget.

## Normal workflow

1. Obtain an evaluation or login bearer token.
2. Search or inspect menu.
3. Apply constraints.
4. Add to cart.
5. Preview.
6. Obtain human approval.
7. Place with `confirmation_id`.
8. Track or cancel.

## High-value workflow

For totals strictly above Rs. 2,000, the first `place_order` call returns `high_value_confirmation_required: true` and a challenge reference. Obtain separate user approval, call `preview_order` with `high_value_challenge_id`, obtain approval again, then call `place_order` with the final `confirmation_id`.

## Authentication example

```powershell
$response = Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:4000/api/eval/token" `
  -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":300}'
$token = $response.token
```

## Inspector

Use the MCP Inspector CLI with HTTP transport and an `Authorization: Bearer $token` header. Third-party MCP hosts may require their own OAuth or bearer-header integration; Inspector success does not guarantee every host-specific configuration.
