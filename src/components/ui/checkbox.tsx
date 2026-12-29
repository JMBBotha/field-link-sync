import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Shared Checkbox with a 44×44px touch target wrapping a crisp 18×18px visual box.
 * Negative margin (-m-3) keeps the layout footprint compact (~20px) so flex rows
 * don't jump while mobile taps always hit a full 44×44px target without stretching.
 */
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    data-no-min=""
    className={cn(
      "group peer relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] -m-3 shrink-0 cursor-pointer items-center justify-center rounded-md bg-transparent p-0 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  >
    <span
      aria-hidden="true"
      className={cn(
        "flex h-[18px] w-[18px] items-center justify-center rounded-[4px] border border-primary bg-background transition-colors",
        "group-hover:border-primary/80 group-active:scale-95",
        "group-data-[state=checked]:bg-primary group-data-[state=checked]:text-primary-foreground",
        "group-data-[state=indeterminate]:bg-primary group-data-[state=indeterminate]:text-primary-foreground",
      )}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
      </CheckboxPrimitive.Indicator>
    </span>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
