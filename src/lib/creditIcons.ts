import type { Component } from "svelte";
import { Car, CreditCard, Laptop, UserRound } from "@lucide/svelte";

export function creditIcon(icon: string): Component {
  if (icon === "car") return Car;
  if (icon === "laptop") return Laptop;
  if (icon === "user") return UserRound;
  return CreditCard;
}
