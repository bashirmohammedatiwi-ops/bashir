import { FlashSaleBand } from "@/components/home/FlashSaleBand";
import { HomeHero } from "@/components/home/HomeHero";
import { HomeShelf, type ShelfContext } from "@/components/home/HomeShelves";
import { SectionView, SpotlightSection, estimateHeight } from "@/components/home/Sections";
import { Deferred } from "@/components/ui/Deferred";
import { SafeSection } from "@/components/ui/SafeSection";
import { currentWorld, getHome, getWorldDetail, getWorlds } from "@/lib/data";
import { heroBanners, heroCategories, resolveHomeSlots } from "@/lib/homeSlots";

export const revalidate = 60;

/**
 * الرئيسية = رئيسية التطبيق: رأس العالم (محدّد العوالم، البنرات، الأقسام)، ثم رفوف الزيارة
 * (السلة، الكوبونات، «اطلبيها مرة ثانية»)، ثم أقسام منشئ الرئيسية بترتيبها تتخلّلها الرفوف الشخصية.
 */
export default async function HomePage({ searchParams }: { searchParams: { world?: string } }) {
  const [worlds, world] = await Promise.all([getWorlds(), currentWorld(searchParams.world)]);
  // منتجات البطاقات تصل مخفّفة من getHome (slimHomeFeed).
  const [feed, detail] = await Promise.all([getHome(world?.slug).catch(() => null), world ? getWorldDetail(world.slug) : null]);
  if (!feed) {
    return (
      <div className="container py-24 text-center">
        <p className="text-lg font-bold">تعذّر تحميل المتجر حالياً</p>
        <p className="mt-2 text-ink-muted">حاولي بعد لحظات</p>
      </div>
    );
  }
  const fullWorld = world ? { ...world, ...(detail ?? {}), homeShelves: feed.world?.homeShelves ?? detail?.homeShelves ?? null } : null;
  const slots = resolveHomeSlots({ ...feed, world: fullWorld }, { personal: !!world });
  const ctx: ShelfContext = { world: fullWorld, worlds, categories: feed.categories, brands: feed.brands };
  let cmsIndex = 0;

  return (
    <div className="pb-4">
      <SafeSection name="hero">
        <HomeHero worlds={worlds} world={fullWorld} banners={heroBanners(feed)} categories={heroCategories(feed)} />
      </SafeSection>

      {slots.map((slot) => {
        if (slot.kind === "shelf") {
          return (
            <SafeSection key={slot.key} name={slot.key}>
              <HomeShelf kind={slot.shelf} ctx={ctx} />
            </SafeSection>
          );
        }
        if (slot.kind === "flashSale") {
          return (
            <SafeSection key={slot.key} name="flash-sale">
              <FlashSaleBand endsAt={slot.section.endsAt!} products={slot.section.products ?? []} />
            </SafeSection>
          );
        }
        const s = slot.section;
        const i = cmsIndex++;
        const view = slot.spotlight ? <SpotlightSection s={s} priority={i < 2} /> : <SectionView s={s} priority={i < 2} />;
        return (
          <SafeSection key={slot.key} name={`section-${s.type}`}>
            {i < 2 ? view : <Deferred estimate={estimateHeight(s)}>{view}</Deferred>}
          </SafeSection>
        );
      })}
    </div>
  );
}
