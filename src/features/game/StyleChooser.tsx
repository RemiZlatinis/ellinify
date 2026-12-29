import { Button, Card } from "@/components/ui";
import type { ModStyleView } from "@/lib/contracts";
import { gameCopy } from "./copy";

export interface StyleChooserProps {
  gameId: string;
  styles: readonly ModStyleView[];
  selected: string;
  installedStyle: string | null;
  /** Show the explicit switch button (installed state). */
  showSwitch: boolean;
  switching: boolean;
  onSelect: (styleId: string) => void;
  onSwitch: () => void;
}

export function StyleChooser({
  gameId,
  styles,
  selected,
  installedStyle,
  showSwitch,
  switching,
  onSelect,
  onSwitch,
}: StyleChooserProps) {
  if (styles.length === 0) return null;
  const selectedStyle = styles.find((style) => style.id === selected) ?? styles[0]!;
  const canSwitch = installedStyle !== selected;
  const switchLabel = installedStyle ? gameCopy.style.switchButton : gameCopy.style.applyButton;

  return (
    <Card role="region" aria-label={gameCopy.style.heading} className="game-style">
      <fieldset className="game-style__fieldset">
        <legend className="game-style__heading">{gameCopy.style.heading}</legend>
        <p className="game-style__intro">{gameCopy.style.intro}</p>
        <div className="game-style__options">
          {styles.map((style) => {
            const checked = style.id === selected;
            const isCurrent = style.id === installedStyle;
            return (
              <label
                key={style.id}
                className={`game-style__option${checked ? " game-style__option--checked" : ""}`}
              >
                <input
                  type="radio"
                  name={`${gameId}-style`}
                  value={style.id}
                  checked={checked}
                  disabled={switching}
                  onChange={() => onSelect(style.id)}
                />
                <span className="game-style__option-body">
                  <span className="game-style__name">
                    {style.nameEl}
                    {isCurrent ? (
                      <span className="game-style__current">{gameCopy.style.current}</span>
                    ) : null}
                  </span>
                  <span className="game-style__desc">{style.descriptionEl}</span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="game-style__selected">{gameCopy.style.selected(selectedStyle.nameEl)}</p>
        {showSwitch ? (
          <div className="game-style__actions">
            <Button
              variant="secondary"
              loading={switching}
              disabled={!canSwitch || switching}
              onClick={onSwitch}
            >
              {switching ? gameCopy.style.switching : switchLabel}
            </Button>
            {!canSwitch ? null : <p className="game-style__hint">{gameCopy.style.switchHint}</p>}
          </div>
        ) : (
          <p className="game-style__hint">{gameCopy.style.appliesHint}</p>
        )}
      </fieldset>
    </Card>
  );
}
