import type { Tag } from '@mydaily/shared';
import { IconTooltip } from './IconTooltip';
import { InkDropMark } from './InkDropMark';

interface EntryTagRowProps {
  tags: Tag[];
  selectedTagId?: string | null;
  onSelectTag: (tagId: string) => void;
}

/**
 * Renders an entry's tags anchored cleanly at the bottom-right of the post.
 * When a post has more than 3 tags, automatically switches to icon-only ink marks
 * while keeping the exact same `size="sm"` dimensions (zero size jump or scaling).
 */
const COMPACT_TAG_THRESHOLD = 3;

export function EntryTagRow({ tags, selectedTagId = null, onSelectTag }: EntryTagRowProps) {
  if (tags.length === 0) return null;
  const iconOnly = tags.length > COMPACT_TAG_THRESHOLD;

  return (
    <div
      className={`flex flex-wrap items-center justify-end pt-0.5 ${
        iconOnly ? 'gap-1.5' : 'gap-x-2.5 gap-y-1'
      }`}
    >
      {tags.map((tag) => {
        const active = selectedTagId === tag.id;
        const button = (
          <button
            type="button"
            onClick={() => onSelectTag(tag.id)}
            aria-label={tag.name}
            className={`inline-flex items-center gap-1 text-[11.5px] transition cursor-pointer whitespace-nowrap shrink-0 ${
              active ? 'text-black font-medium' : 'text-[#777777] hover:text-black'
            }`}
          >
            <InkDropMark id={tag.id} colorKey={tag.colorKey} size="sm" active={active} />
            {!iconOnly && <span>{tag.name}</span>}
          </button>
        );

        return iconOnly ? (
          <IconTooltip key={tag.id} label={tag.name} align="right">
            {button}
          </IconTooltip>
        ) : (
          <span key={tag.id} className="inline-flex">
            {button}
          </span>
        );
      })}
    </div>
  );
}
