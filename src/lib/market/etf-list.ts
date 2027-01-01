/**
 * The funds on the ETF list, by what each is for. Kept by hand: the price source calls every fund a fund and never says
 * what kind. Chosen to show a range, not as the best of each: a fund missing here is no verdict on it.
 */
export const FUND_ANGLES = [
  { id: 'broad', name: 'Whole market', about: 'Hundreds of companies in one unit.' },
  { id: 'dividends', name: 'Dividends', about: 'Companies that pay out more of their profit.' },
  { id: 'growth', name: 'Growth', about: 'Companies expected to grow fast, with bigger swings.' },
  { id: 'managed', name: 'Managed', about: 'People or rules choose the holdings, not a plain index.' },
  { id: 'sector', name: 'Industries', about: 'One industry, with strong years and hard falls.' },
  { id: 'small', name: 'Small companies', about: 'Smaller companies, which move more.' },
  { id: 'steady', name: 'Quality and steady', about: 'Chosen for sound finances or smaller swings.' },
  { id: 'bonds', name: 'Bonds and gold', about: 'Loans and gold, which often move apart from shares.' },
] as const;

export type FundAngle = (typeof FUND_ANGLES)[number]['id'];

export interface ListedFund {
  symbol: string;
  name: string;
  angle: FundAngle;
}

export const LISTED_FUNDS: readonly ListedFund[] = [
  { symbol: 'VAS.AX', name: 'Vanguard Australian Shares Index ETF', angle: 'broad' },
  { symbol: 'VGS.AX', name: 'Vanguard MSCI Index International Shares ETF', angle: 'broad' },
  { symbol: 'IVV.AX', name: 'iShares S&P 500 ETF', angle: 'broad' },
  { symbol: 'A200.AX', name: 'Betashares Australia 200 ETF', angle: 'broad' },
  { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', angle: 'broad' },
  { symbol: 'VTI', name: 'Vanguard Morningstar Total Stock Market ETF', angle: 'broad' },
  { symbol: 'VT', name: 'Vanguard Total World Stock', angle: 'broad' },
  { symbol: 'VHY.AX', name: 'Vanguard Australian Shares High Yield ETF', angle: 'dividends' },
  { symbol: 'SYI.AX', name: 'SPDR MSCI Australia Select High Dividend', angle: 'dividends' },
  { symbol: 'IHD.AX', name: 'iShares ASX Dividend Opportunities', angle: 'dividends' },
  { symbol: 'SCHD', name: 'Schwab U.S. Dividend Equity ETF', angle: 'dividends' },
  { symbol: 'VYM', name: 'Vanguard High Dividend Yield', angle: 'dividends' },
  { symbol: 'HDV', name: 'iShares Core High Dividend ETF', angle: 'dividends' },
  { symbol: 'DGRO', name: 'iShares Core Dividend Growth ETF', angle: 'dividends' },
  { symbol: 'NDQ.AX', name: 'Betashares NASDAQ 100 ETF', angle: 'growth' },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', angle: 'growth' },
  { symbol: 'VUG', name: 'Vanguard Morningstar Growth ETF', angle: 'growth' },
  { symbol: 'SCHG', name: 'Schwab U.S. Large-Cap Growth ETF', angle: 'growth' },
  { symbol: 'IWF', name: 'iShares Russell 1000 Growth ETF', angle: 'growth' },
  { symbol: 'MGK', name: 'Vanguard Morningstar Mega Cap Growth ETF', angle: 'growth' },
  { symbol: 'JEPI', name: 'JPMorgan Equity Premium Income ETF', angle: 'managed' },
  { symbol: 'JEPQ', name: 'JPMorgan Nasdaq Equity Premium Income ETF', angle: 'managed' },
  { symbol: 'DYNF', name: 'iShares US Equity Factor Rotation Active', angle: 'managed' },
  { symbol: 'CGDV', name: 'Capital Group Dividend Value ETF', angle: 'managed' },
  { symbol: 'AVUV', name: 'Avantis US Small Cap Value ETF', angle: 'managed' },
  { symbol: 'ARKK', name: 'ARK Innovation ETF', angle: 'managed' },
  { symbol: 'SMH', name: 'VanEck Semiconductor ETF', angle: 'sector' },
  { symbol: 'XLK', name: 'Technology Select Sector SPDR', angle: 'sector' },
  { symbol: 'VGT', name: 'Vanguard Information Technology', angle: 'sector' },
  { symbol: 'XLV', name: 'Health Care Select Sector SPDR', angle: 'sector' },
  { symbol: 'XLE', name: 'Energy Select Sector SPDR', angle: 'sector' },
  { symbol: 'ITA', name: 'iShares U.S. Aerospace & Defense ETF', angle: 'sector' },
  { symbol: 'HACK.AX', name: 'Betashares Global Cybersecurity', angle: 'sector' },
  { symbol: 'IWM', name: 'iShares Russell 2000 ETF', angle: 'small' },
  { symbol: 'VB', name: 'Vanguard Morningstar Small-Cap ETF', angle: 'small' },
  { symbol: 'VSO.AX', name: 'Vanguard Australian Small Companies', angle: 'small' },
  { symbol: 'USMV', name: 'iShares MSCI USA Min Vol Factor ETF', angle: 'steady' },
  { symbol: 'SPLV', name: 'Invesco S&P 500 Low Volatility ETF', angle: 'steady' },
  { symbol: 'QUAL', name: 'iShares MSCI USA Quality Factor ETF', angle: 'steady' },
  { symbol: 'QUAL.AX', name: 'VanEck MSCI International Quality', angle: 'steady' },
  { symbol: 'VAF.AX', name: 'Vanguard Australian Fixed Interest Index ETF', angle: 'bonds' },
  { symbol: 'AGG', name: 'iShares Core U.S. Aggregate Bond ETF', angle: 'bonds' },
  { symbol: 'BND', name: 'Vanguard Total Bond Market', angle: 'bonds' },
  { symbol: 'GOLD.AX', name: 'Global X Physical Gold', angle: 'bonds' },
  { symbol: 'GLD', name: 'SPDR Gold Shares', angle: 'bonds' },
];
