// Тусламжийн утас. CLAUDE.md: одоогоор ЗӨВХӨН 1800-2000. Бусдыг баг ярилцаж нэмнэ.
// Апп дотор хадгалагдана, интернэтгүй ажиллана.

export interface Hotline {
  id: string;
  display: string;
  tel: string;
}

export const HOTLINES: readonly Hotline[] = [
  { id: 'mental-health', display: '1800-2000', tel: 'tel:18002000' },
] as const;

export const PRIMARY_HOTLINE: Hotline = HOTLINES[0] as Hotline;
