import { SignJWT } from "jose";

const args = new Map(
  process.argv.slice(2).map((value, index, values) =>
    value.startsWith("--") ? [value.slice(2), values[index + 1]] : ["", ""]
  )
);

const secret = process.env.JWT_SECRET;
if (!secret) {
  throw new Error("Set JWT_SECRET in the local environment before generating a token");
}
const subject = args.get("subject") ?? "synthetic-user-a";
const expires = Number(args.get("expires") ?? 300);
if (!Number.isInteger(expires) || expires < 1) {
  throw new Error("--expires must be a positive integer");
}

const token = await new SignJWT({ role: "synthetic-test" })
  .setProtectedHeader({ alg: "HS256" })
  .setSubject(subject)
  .setIssuedAt()
  .setExpirationTime(`${expires}s`)
  .sign(new TextEncoder().encode(secret));

console.log(token);
