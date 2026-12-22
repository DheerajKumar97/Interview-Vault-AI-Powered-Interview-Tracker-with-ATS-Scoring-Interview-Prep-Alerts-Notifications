import * as React from "react";
import { X, Check, ChevronsUpDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
    Command,
    CommandGroup,
    CommandItem,
    CommandList,
    CommandInput,
    CommandEmpty,
} from "@/components/ui/command";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface Option {
    label: string;
    value: string;
}

interface MultiSelectProps {
    options: Option[];
    selected: string[];
    onChange: (selected: string[]) => void;
    placeholder?: string;
    className?: string;
    compactSummary?: boolean;
    icon?: React.ReactNode;
    summaryNoun?: string;
    popoverClassName?: string;
}

export function MultiSelect({
    options,
    selected,
    onChange,
    placeholder = "Select items...",
    className,
    compactSummary = false,
    icon,
    summaryNoun = "selected",
    popoverClassName,
}: MultiSelectProps) {
    const [open, setOpen] = React.useState(false);

    const handleUnselect = (item: string) => {
        onChange(selected.filter((i) => i !== item));
    };

    const handleSelect = (item: string) => {
        if (selected.includes(item)) {
            onChange(selected.filter((i) => i !== item));
        } else {
            onChange([...selected, item]);
        }
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className={cn(
                        "w-full justify-between hover:bg-background",
                        compactSummary ? "h-8 min-h-8 px-2.5 py-1 text-xs" : "h-auto min-h-10 px-3 py-2",
                        className
                    )}
                >
                    {compactSummary ? (
                        <div className="flex items-center gap-1.5 min-w-0 flex-1 text-left">
                            {icon}
                            {selected.length === 0 ? (
                                <span className="text-slate-600 font-normal text-xs truncate">{placeholder}</span>
                            ) : selected.length === 1 ? (
                                <span className="truncate text-xs font-medium text-slate-800">
                                    {options.find((o) => o.value === selected[0])?.label || selected[0]}
                                </span>
                            ) : (
                                <Badge variant="secondary" className="text-[11px] px-1.5 py-0 font-medium whitespace-nowrap">
                                    {selected.length} {summaryNoun}
                                </Badge>
                            )}
                        </div>
                    ) : (
                        <div className="flex gap-1 flex-wrap text-left">
                            {selected.length === 0 && (
                                <span className="text-muted-foreground font-normal">{placeholder}</span>
                            )}
                            {selected.map((item) => {
                                const option = options.find((o) => o.value === item);
                                return (
                                    <Badge key={item} variant="secondary" className="mr-1 mb-1">
                                        {option?.label || item}
                                        <div
                                            className="ml-1 ring-offset-background rounded-full outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 cursor-pointer"
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    handleUnselect(item);
                                                }
                                            }}
                                            onMouseDown={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                            }}
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                handleUnselect(item);
                                            }}
                                        >
                                            <X className="h-3 w-3 text-muted-foreground hover:text-foreground" />
                                        </div>
                                    </Badge>
                                );
                            })}
                        </div>
                    )}
                    <div className="flex items-center gap-1 ml-1.5 shrink-0">
                        {compactSummary && selected.length > 0 && (
                            <span
                                role="button"
                                tabIndex={0}
                                aria-label={`Clear ${placeholder}`}
                                className="rounded-full p-0.5 hover:bg-slate-200/80 text-slate-400 hover:text-slate-700"
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                }}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onChange([]);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        onChange([]);
                                    }
                                }}
                            >
                                <X className="h-3 w-3" />
                            </span>
                        )}
                        <ChevronsUpDown className="h-3.5 w-3.5 opacity-50" />
                    </div>
                </Button>
            </PopoverTrigger>
            <PopoverContent className={cn("w-full p-0", popoverClassName)} align="start">
                <Command>
                    <CommandInput placeholder="Search..." />
                    <CommandList>
                        <CommandEmpty>No results found.</CommandEmpty>
                        <CommandGroup className="max-h-64 overflow-auto">
                            {options.map((option) => (
                                <CommandItem
                                    key={option.value}
                                    value={option.label}
                                    onSelect={() => {
                                        handleSelect(option.value);
                                    }}
                                    className="cursor-pointer"
                                >
                                    <div
                                        className={cn(
                                            "mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary",
                                            selected.includes(option.value)
                                                ? "bg-primary text-primary-foreground"
                                                : "opacity-50 [&_svg]:invisible"
                                        )}
                                    >
                                        <Check className={cn("h-4 w-4")} />
                                    </div>
                                    {option.label}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
