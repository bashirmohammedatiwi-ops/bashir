import clsx from "clsx";

/** إطار هاتف بسيط حول لقطة شاشة حقيقية من التطبيق. */
export function Phone({ src, alt, className, priority }: { src: string; alt: string; className?: string; priority?: boolean }) {
  return (
    // لا position هنا: من يستدعيه يحدد (absolute للتكديس في البطل).
    <div className={clsx("rounded-[2.6rem] bg-night p-[7px] shadow-float ring-1 ring-white/10", className)}>
      <div className="relative overflow-hidden rounded-[2.15rem] bg-white">
        <div className="absolute left-1/2 top-[6px] z-10 h-[16px] w-[34%] -translate-x-1/2 rounded-full bg-night" aria-hidden />
        <img src={src} alt={alt} width={600} height={1176} className="block h-auto w-full" loading={priority ? "eager" : "lazy"} decoding="async" />
      </div>
    </div>
  );
}
