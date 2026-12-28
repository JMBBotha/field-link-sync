import samsungLogo from "@/assets/samsung-logo.png";

/** Slim “Powered by SAMSUNG” credit, right-aligned under the floating phone tab row. */
export default function SamsungDockCredit() {
  return (
    <div className="fl-dock-samsung" data-testid="dock-samsung" aria-hidden="true">
      <span>Powered by</span>
      <img src={samsungLogo} alt="" />
    </div>
  );
}
