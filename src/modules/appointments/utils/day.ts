interface IDay {
    year: number;
    month: number;
    day: number;
}

// Dia no fuso do negócio, sempre como texto ("yyyy-MM-dd"): num Date, outro fuso poderia trocar o dia.
export function formatDay({ year, month, day }: IDay): string {
    return [String(year).padStart(4, '0'), ...[month, day].map(part => String(part).padStart(2, '0'))].join('-');
}

export function parseDay(text: string): IDay {
    const [year, month, day] = text.split('-').map(Number);
    return { year, month, day };
}
