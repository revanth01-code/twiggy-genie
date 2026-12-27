import { z } from "zod";
import { CITY_FALLBACK_COORDINATES } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";
import { CommerceError } from "../common/errors.js";
import { estimatedEtaMinutes } from "../delivery/eta.service.js";
import {
  effectiveBudget, effectiveDiet,
  validateAllergens,
  validateDiet,
  validateQuantity
} from "../safety/safety.service.js";
import type { SafetyUser, CartConstraints } from "../safety/safety.service.js";
import type { Prisma, VegType } from "../generated/prisma/client.js";

import { constraintsSchema, constraintsFromCart, tighten } from "../safety/limits.js";

function locationForUser(user: SafetyUser) {
  if (user.latitude !== null && user.longitude !== null) {
    return { latitude: user.latitude, longitude: user.longitude, estimated: false };
  }
  const fallback = CITY_FALLBACK_COORDINATES[user.city as keyof typeof CITY_FALLBACK_COORDINATES];
  return fallback ? { ...fallback, estimated: true } : { latitude: 0, longitude: 0, estimated: true };
}

async function serialize<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof Object &&
          "code" in error &&
          (error as { code?: string }).code === "P2034") {
        continue;
      }
      throw error;
    }
  }
  throw new CommerceError("VALIDATION_ERROR", "Cart mutation conflicted with a concurrent update", 409);
}

export async function getCart(user: SafetyUser) {
  const cart = await prisma.cart.findUnique({
    where: { userId: user.id },
    include: {
      restaurant: true,
      items: {
        include: { dish: true },
        orderBy: [{ dishId: "asc" }]
      }
    }
  });
  if (!cart) {
    return emptyCartResponse(user);
  }
  return cartResponse(user, cart);
}

function emptyCartResponse(user: SafetyUser) {
  return {
    id: null,
    version: 0,
    restaurant: null,
    items: [],
    totalPaise: 0,
    estimatedEtaMinutes: null,
    effectiveBudgetPaise: user.defaultBudgetPaise,
    constraints: {},
    eligibilityIssues: [],
    estimatedLocationUsed: user.latitude === null || user.longitude === null
  };
}

function cartResponse(
  user: SafetyUser,
  cart: {
    id: string;
    version: number;
    restaurant: { id: string; name: string; city: string; isOpen: boolean; latitude: number; longitude: number } | null;
    items: Array<{
      dishId: string;
      quantity: number;
      dish: {
        id: string;
        name: string;
        vegType: VegType;
        jainFriendly: boolean;
        spiceLevel: number;
        allergens: string[];
        pricePaise: number;
        prepMinutes: number;
        rating: number;
      };
    }>;
    excludedAllergens: string[];
    requestedDiet: NonNullable<CartConstraints["diet"]> | null;
    maxBudgetPaise: number | null;
    maxEtaMinutes: number | null;
    minSpiceLevel: number | null;
    maxSpiceLevel: number | null;
  }
) {
  const constraints = constraintsFromCart(cart,user);
  const location = locationForUser(user);
  const totalPaise = cart.items.reduce(
    (total, item) => total + item.quantity * item.dish.pricePaise,
    0
  );
  const maxPrep = cart.items.reduce(
    (maximum, item) => Math.max(maximum, item.dish.prepMinutes),
    0
  );
  const eta = cart.restaurant
    ? estimatedEtaMinutes(
        cart.restaurant.latitude,
        cart.restaurant.longitude,
        location.latitude,
        location.longitude,
        maxPrep
      )
    : null;
  const issues: string[] = [];
  if(cart.restaurant && cart.restaurant.city!==user.city) issues.push("CITY_MISMATCH");
  if(cart.restaurant && !cart.restaurant.isOpen) issues.push("RESTAURANT_CLOSED");
  if(totalPaise>effectiveBudget(user,constraints)) issues.push("BUDGET_EXCEEDED");
  if(eta!==null && constraints.maxEtaMinutes!==undefined && eta>constraints.maxEtaMinutes) issues.push("ETA_EXCEEDED");
  for (const item of cart.items) {
    try {
      validateDiet(user, item.dish, constraints);
    } catch (error) {
      if (!(error instanceof CommerceError)) throw error;
      issues.push(error.code, item.dish.name + " · " + error.message);
    }
    try {
      validateAllergens(user, item.dish, constraints);
    } catch (error) {
      if (!(error instanceof CommerceError)) throw error;
      issues.push(error.code, item.dish.name + " · " + error.message);
    }
  }
  return {
    id: cart.id,
    version: cart.version,
    restaurant: cart.restaurant ? {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
      isOpen: cart.restaurant.isOpen
    } : null,
    items: cart.items.map((item) => ({
      dishId: item.dishId,
      name: item.dish.name,
      quantity: item.quantity,
      unitPricePaise: item.dish.pricePaise,
      subtotalPaise: item.quantity * item.dish.pricePaise
    })),
    totalPaise,
    estimatedEtaMinutes: eta,
    effectiveBudgetPaise: effectiveBudget(user, constraints),
    constraints: {
      excludedAllergens: cart.excludedAllergens,
      requestedDiet: constraints.diet ?? null,
      maxBudgetPaise: cart.maxBudgetPaise,
      maxEtaMinutes: cart.maxEtaMinutes,
      minSpiceLevel: cart.minSpiceLevel,
      maxSpiceLevel: cart.maxSpiceLevel
    },
    eligibilityIssues: [...new Set(issues)],
    estimatedLocationUsed: location.estimated
  };
}

function validateSpice(level: number, constraints: CartConstraints) {
  if (constraints.minSpiceLevel !== undefined && level < constraints.minSpiceLevel) {
    throw new CommerceError("CART_CONSTRAINT_CONFLICT", "Dish is below the minimum spice constraint", 409);
  }
  if (constraints.maxSpiceLevel !== undefined && level > constraints.maxSpiceLevel) {
    throw new CommerceError("CART_CONSTRAINT_CONFLICT", "Dish exceeds the maximum spice constraint", 409);
  }
}

async function checkProfile(tx:Prisma.TransactionClient, user:SafetyUser) {
  const owner = await tx.user.findUnique({where:{id:user.id},select:{profileVersion:true}});
  if (owner?.profileVersion !== user.profileVersion)
    throw new CommerceError("PROFILE_CHANGED","Reload current preferences before editing",409);
}

function checkContents(user:SafetyUser, cart:Parameters<typeof cartResponse>[1], constraints:CartConstraints) {
  if(cart.restaurant?.city!==user.city) throw new CommerceError("CITY_MISMATCH","Cart is outside the current delivery city",409);
  if(!cart.restaurant.isOpen) throw new CommerceError("RESTAURANT_CLOSED","Restaurant is closed",409);
  for(const item of cart.items){
    validateDiet(user,item.dish,constraints);
    validateAllergens(user,item.dish,constraints);
    validateSpice(item.dish.spiceLevel,constraints);
  }
}

function checkVersion(cart: { version: number } | null, expected?: number) {
  if (expected !== undefined && (cart?.version ?? 0) !== expected)
    throw new CommerceError("CART_CHANGED", "Cart changed since approval was requested", 409);
}

export async function addCartItem(user: SafetyUser, dishId: string, quantity: number, expectedVersion?: number) {
  validateQuantity(quantity);
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const dish = await tx.dish.findUnique({
      where: { id: dishId },
      include: { restaurant: true }
    });
    if (!dish) throw new CommerceError("DISH_NOT_FOUND", "Dish not found", 404, { dishId });
    if (!dish.restaurant.isOpen) throw new CommerceError("RESTAURANT_CLOSED", "Restaurant is closed", 409);
    if (dish.restaurant.city !== user.city) {
      throw new CommerceError("CITY_MISMATCH", "Dish is outside the user's city", 409);
    }
    validateDiet(user, dish);
    validateAllergens(user, dish);

    const current = await tx.cart.findUnique({
      where: {userId:user.id}, include:{items:{where:{dishId}, select:{quantity:true}}}
    });
    checkVersion(current, expectedVersion);
    if (current?.restaurantId && current.restaurantId !== dish.restaurantId) {
      throw new CommerceError("CART_RESTAURANT_MISMATCH", "Cart belongs to another restaurant", 409);
    }
    const constraints = current ? constraintsFromCart(current,user) : {};
    validateDiet(user, dish, constraints);
    validateAllergens(user, dish, constraints);
    validateSpice(dish.spiceLevel, constraints);

    const cart = current ?? await tx.cart.create({
      data: {userId:user.id, restaurantId:dish.restaurantId, profileVersion:user.profileVersion}
    });
    const existing = current?.items[0];
    const newQuantity = existing ? existing.quantity + quantity : quantity;
    validateQuantity(newQuantity);
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
      create: { cartId: cart.id, dishId, quantity },
      update: { quantity: newQuantity }
    });
    const authoritative = await tx.cart.update({
      where: { id: cart.id },
      data: {restaurantId:dish.restaurantId,profileVersion:user.profileVersion,version:{increment:1}},
      include: { restaurant: true, items: { include: { dish: true }, orderBy: [{ dishId: "asc" }] } }
    });
    checkContents(user,authoritative,constraints);
    const response = cartResponse(user, authoritative);
    const budget = effectiveBudget(user, constraints);
    if (response.totalPaise > budget) {
      throw new CommerceError("BUDGET_EXCEEDED", "Prospective cart total exceeds the effective budget", 409, {
        requestedTotalPaise: response.totalPaise,
        effectiveBudgetPaise: budget
      });
    }
    if (constraints.maxEtaMinutes !== undefined &&
        response.estimatedEtaMinutes !== null &&
        response.estimatedEtaMinutes > constraints.maxEtaMinutes) {
      throw new CommerceError("ETA_EXCEEDED", "Prospective cart ETA exceeds the constraint", 409);
    }
    return response;
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function updateCartItem(user: SafetyUser, dishId: string, quantity: number, expectedVersion?: number) {
  validateQuantity(quantity);
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { restaurant: true, items: { include: { dish: { include: { restaurant: true } } } } }
    });
    checkVersion(cart, expectedVersion);
    if (!cart) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId });
    const item = cart.items.find((entry) => entry.dishId === dishId);
    if (!item) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId });
    const constraints = constraintsFromCart(cart,user);
    await tx.cartItem.update({
      where: { cartId_dishId: { cartId: cart.id, dishId } },
      data: { quantity }
    });
    const authoritative = await tx.cart.findUnique({
      where: { id: cart.id },
      include: { restaurant: true, items: { include: { dish: true }, orderBy: [{ dishId: "asc" }] } }
    });
    if (!authoritative) throw new CommerceError("VALIDATION_ERROR", "Cart missing during update", 500);
    checkContents(user,authoritative,constraints);
    const response = cartResponse(user, authoritative);

    if (response.totalPaise > effectiveBudget(user, constraints)) {
      throw new CommerceError("BUDGET_EXCEEDED", "Prospective cart total exceeds the effective budget", 409, {
        requestedTotalPaise: response.totalPaise,
        effectiveBudgetPaise: effectiveBudget(user, constraints)
      });
    }
    if (constraints.maxEtaMinutes !== undefined &&
        response.estimatedEtaMinutes !== null &&
        response.estimatedEtaMinutes > constraints.maxEtaMinutes) {
      throw new CommerceError("ETA_EXCEEDED", "Prospective cart ETA exceeds the constraint", 409);
    }
    await tx.cart.update({
      where: { id: cart.id },
      data: { profileVersion:user.profileVersion,version: { increment: 1 } }
    });
    return { ...response, version: authoritative.version + 1 };
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function removeCartItem(user: SafetyUser, dishId: string, expectedVersion?: number) {
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true }
    });
    checkVersion(cart, expectedVersion);
    if (!cart) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId });
    const item = cart.items.find((entry) => entry.dishId === dishId);
    if (!item) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId });
    await tx.cartItem.delete({
      where: { cartId_dishId: { cartId: cart.id, dishId } }
    });
    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: {
        ...(remaining === 0 ? { restaurantId: null } : {}),
        profileVersion:user.profileVersion,
        version: { increment: 1 }
      }
    });
    const authoritative = await tx.cart.findUnique({
      where: { id: cart.id },
      include: { restaurant: true, items: { include: { dish: true }, orderBy: [{ dishId: "asc" }] } }
    });
    if (!authoritative) throw new CommerceError("VALIDATION_ERROR", "Cart missing after removal", 500);
    return cartResponse(user, authoritative);
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function clearCart(user: SafetyUser, expectedVersion?: number) {
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const cart = await tx.cart.findUnique({ where: { userId: user.id } });
    checkVersion(cart, expectedVersion);
    if (cart) {
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      const cleared = await tx.cart.update({
        where: { id: cart.id },
        data: {
          restaurantId: null,
          excludedAllergens: [],
          requestedDiet: null,
          maxBudgetPaise: null,
          maxEtaMinutes: null,
          minSpiceLevel: null,
          maxSpiceLevel: null,
          profileVersion: user.profileVersion,
          version: { increment: 1 }
        }
      });
      return cartResponse(user,{...cleared,restaurant:null,items:[]});
    }
    return emptyCartResponse(user);
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function swapCartItem(
  user: SafetyUser,
  oldDishId: string,
  newDishId: string,
  quantity?: number, expectedVersion?: number) {
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true }
    });
    checkVersion(cart, expectedVersion);
    if (!cart) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId: oldDishId });
    const oldItem = cart.items.find((item) => item.dishId === oldDishId);
    if (!oldItem) throw new CommerceError("CART_ITEM_NOT_FOUND", "Cart item not found", 404, { dishId: oldDishId });
    const replacement = await tx.dish.findUnique({
      where: { id: newDishId },
      include: { restaurant: true }
    });
    if (!replacement) throw new CommerceError("DISH_NOT_FOUND", "Dish not found", 404, { dishId: newDishId });
    if (!replacement.restaurant.isOpen) throw new CommerceError("RESTAURANT_CLOSED", "Restaurant is closed", 409);
    if (replacement.restaurant.city !== user.city) {
      throw new CommerceError("CITY_MISMATCH", "Dish is outside the user's city", 409);
    }
    if (cart.restaurantId && cart.restaurantId !== replacement.restaurantId) {
      throw new CommerceError("CART_RESTAURANT_MISMATCH", "Replacement belongs to another restaurant", 409);
    }
    const targetQuantity = quantity ?? oldItem.quantity;
    validateQuantity(targetQuantity);
    const constraints = constraintsFromCart(cart,user);
    validateDiet(user, replacement, constraints);
    validateAllergens(user, replacement, constraints);
    validateSpice(replacement.spiceLevel, constraints);

    await tx.cartItem.delete({
      where: { cartId_dishId: { cartId: cart.id, dishId: oldDishId } }
    });
    await tx.cartItem.upsert({
      where: { cartId_dishId: { cartId: cart.id, dishId: newDishId } },
      create: { cartId: cart.id, dishId: newDishId, quantity: targetQuantity },
      update: { quantity: targetQuantity }
    });
    const authoritative = await tx.cart.findUnique({
      where: { id: cart.id },
      include: { restaurant: true, items: { include: { dish: true }, orderBy: [{ dishId: "asc" }] } }
    });
    if (!authoritative) throw new CommerceError("VALIDATION_ERROR", "Cart missing during swap", 500);
    checkContents(user,authoritative,constraints);
    const response = cartResponse(user, authoritative);
    if (response.totalPaise > effectiveBudget(user, constraints)) {
      throw new CommerceError("BUDGET_EXCEEDED", "Swapped cart exceeds the effective budget", 409);
    }
    if (constraints.maxEtaMinutes !== undefined &&
        response.estimatedEtaMinutes !== null &&
        response.estimatedEtaMinutes > constraints.maxEtaMinutes) {
      throw new CommerceError("ETA_EXCEEDED", "Swapped cart ETA exceeds the constraint", 409);
    }
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: replacement.restaurantId, profileVersion:user.profileVersion, version: { increment: 1 } }
    });
    return { ...response, version: authoritative.version + 1 };
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}

export async function setCartConstraints(user: SafetyUser, raw: unknown, expectedVersion?: number) {
  let parsed: z.infer<typeof constraintsSchema>;
  try {
    parsed = constraintsSchema.parse(raw);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new CommerceError("VALIDATION_ERROR", "Invalid cart constraints", 400, { issues: error.issues });
    }
    throw error;
  }
  return serialize(() => prisma.$transaction(async (tx) => {
    await checkProfile(tx,user);
    const cart = await tx.cart.findUnique({
      where: {userId:user.id},
      include:{restaurant:true, items:{include:{dish:true},orderBy:{dishId:"asc"}}}
    });
    checkVersion(cart, expectedVersion);
    const nextConstraints = tighten(cart ? constraintsFromCart(cart,user) : {}, parsed);
    effectiveDiet(user,nextConstraints);
    const data = {
      excludedAllergens: nextConstraints.excludedAllergens ?? [],
      requestedDiet: nextConstraints.diet ?? null,
      maxBudgetPaise: nextConstraints.maxBudgetPaise ?? null,
      maxEtaMinutes: nextConstraints.maxEtaMinutes ?? null,
      minSpiceLevel: nextConstraints.minSpiceLevel ?? null,
      maxSpiceLevel: nextConstraints.maxSpiceLevel ?? null,
      profileVersion: user.profileVersion
    };
    if(!cart) {
      const created=await tx.cart.create({data:{...data,userId:user.id}});
      return cartResponse(user,{...created,restaurant:null,items:[]});
    }
    for (const item of cart.items) {
      try {
        validateSpice(item.dish.spiceLevel,nextConstraints);
        validateDiet(user, item.dish, nextConstraints);
        validateAllergens(user, item.dish, nextConstraints);
      } catch (error) {
        if (error instanceof CommerceError) {
          throw new CommerceError(
            "CART_CONSTRAINT_CONFLICT",
            "Existing cart item conflicts with tightened constraints",
            409,
            { dishId: item.dishId, conflict: error.code }
          );
        }
        throw error;
      }
    }
    if (cart.items.length > 0) {
      const response = cartResponse(user, cart);
      if (nextConstraints.maxBudgetPaise !== undefined &&
          response.totalPaise > effectiveBudget(user, nextConstraints)) {
        throw new CommerceError(
          "CART_CONSTRAINT_CONFLICT",
          "Existing cart total exceeds the tightened budget",
          409,
          { totalPaise: response.totalPaise, effectiveBudgetPaise: effectiveBudget(user, nextConstraints) }
        );
      }
      if (nextConstraints.maxEtaMinutes !== undefined &&
          response.estimatedEtaMinutes !== null &&
          response.estimatedEtaMinutes > nextConstraints.maxEtaMinutes) {
        throw new CommerceError(
          "CART_CONSTRAINT_CONFLICT",
          "Existing cart ETA exceeds the tightened ETA constraint",
          409
        );
      }
    }
    const updated=await tx.cart.update({where:{id:cart.id},data:{...data,version:{increment:1}}});
    return cartResponse(user,{...cart,...updated});
  }, { isolationLevel: "Serializable", timeout: 10000 }));
}
