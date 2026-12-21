import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex min-h-touch max-w-full min-w-touch shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md text-center type-control whitespace-normal transition-[border-color,box-shadow] ease-out hover:bg-deep hover:text-white focus-visible:bg-white focus-visible:text-primary active:bg-foreground active:text-white disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:size-5',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        soft: 'bg-accent text-primary',
        outline: 'border border-input bg-card text-primary',
        ghost: 'text-primary',
        destructive: 'bg-destructive text-white',
      },
      size: { default: 'px-4 py-2', icon: 'size-touch' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

type BaseButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>

type ButtonProps = BaseButtonProps &
  ({ asChild: true; busy?: never } | { asChild?: false; busy?: boolean })

export function Button({
  asChild = false,
  className,
  variant,
  size,
  type,
  busy,
  disabled,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : 'button'
  return (
    <Component
      data-slot="button"
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
}
