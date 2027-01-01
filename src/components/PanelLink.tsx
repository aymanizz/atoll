import { Button } from '@/components/ui/button';

export default function PanelLink({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <Button type="button" variant="link" size="xs" className="px-0 text-sm" onClick={onClick}>
      {children}
    </Button>
  );
}
