import type { Component } from "svelte";
import {
  ArrowLeftRight,
  ChartCandlestick,
  ChartPie,
  CreditCard,
  Landmark,
  LayoutDashboard,
  Repeat2,
  Settings,
  SlidersHorizontal,
  Tags,
  TrendingUp,
  Wallet,
} from "@lucide/svelte";
import type { ViewId } from "./types";

export const NAV_ICONS: Record<ViewId, Component> = {
  dashboard: LayoutDashboard,
  operations: ArrowLeftRight,
  recurrences: Repeat2,
  budgets: Wallet,
  projection: TrendingUp,
  patrimoine: ChartPie,
  comptes: Landmark,
  investissements: ChartCandlestick,
  credits: CreditCard,
  categories: Tags,
  "finance-settings": SlidersHorizontal,
  settings: Settings,
};
