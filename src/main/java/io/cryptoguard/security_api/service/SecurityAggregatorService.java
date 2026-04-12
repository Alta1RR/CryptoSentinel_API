package io.cryptoguard.security_api.service;

import io.cryptoguard.security_api.Repository.ChainRepository;
import io.cryptoguard.security_api.Repository.ReportRepository;
import io.cryptoguard.security_api.dto.GoPlusResponse;
import io.cryptoguard.security_api.dto.MoralisBalanceResponse;
import io.cryptoguard.security_api.dto.ScorechainResponse;
import io.cryptoguard.security_api.dto.VirusTotalResponse;
import io.cryptoguard.security_api.model.Chain;
import io.cryptoguard.security_api.model.WalletReport;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;

import java.util.List;

/**
 * Основной сервис системы
 * Агрегирует данные из внешних систем безопасности
 * и сопоставляет их с локальной базой данных
 */
@Service
public class SecurityAggregatorService {

    @Value("${moralis.api.key}")
    private String moralisKey;

    @Value("${scorechain.api.key}")
    private String scorechainKey;

    @Value("${virustotal.api.key}")
    private String vtKey;

    private final WebClient webClient;
    private final ChainRepository chainRepository;
    private final ReportRepository reportRepository;

    /**
     * Конструктор с инициализацией WebClient
     * Настроен кастомный DNS-резолвер для корректной работы через VPN/Прокси
     */
    public SecurityAggregatorService(WebClient.Builder builder,
                                     ChainRepository chainRepository,
                                     ReportRepository reportRepository) {
        HttpClient httpClient = HttpClient.create()
                .resolver(io.netty.resolver.DefaultAddressResolverGroup.INSTANCE);

        this.webClient = builder
                .clientConnector(new org.springframework.http.client.reactive.ReactorClientHttpConnector(httpClient))
                .baseUrl("https://api.gopluslabs.io") // Базовый URL для GoPlus по умолчанию
                .defaultHeader("User-Agent", "Mozilla/5.0")
                .build();

        this.chainRepository = chainRepository;
        this.reportRepository = reportRepository;
    }


    // ПУБЛИЧНЫЕ МЕТОДЫ (API ПРИЛОЖЕНИЯ)

    /**
     * Комплексный аудит криптовалютного адреса
     * Результат кешируется для экономии лимитов внешних API
     */
    @Cacheable(value = "walletChecks", key = "#target + #chainName")
    public String checkAddress(String target, String chainName) {
        // 0. Поиск сети в справочнике БД
        List<Chain> chains = chainRepository.findByChainNameContainingIgnoreCase(chainName);
        if (chains.isEmpty()) return "❌ Ошибка: Сеть '" + chainName + "' не найдена в базе.";

        Chain foundChain = chains.get(0);
        String chainId = foundChain.getChainId();

        // Поиск жалоб во внутренней базе данных
        List<WalletReport> internalReports = reportRepository.findAllByAddressIgnoreCase(target);
        StringBuilder internalDbInfo = new StringBuilder();
        if (!internalReports.isEmpty()) {
            internalDbInfo.append("🚨 ВНУТРЕННЯЯ БАЗА ЖАЛОБ:\n");
            internalDbInfo.append("- Найдено репортов: ").append(internalReports.size()).append("\n");
            internalDbInfo.append("- Последняя причина: ").append(internalReports.get(0).getScamType()).append("\n");
            internalDbInfo.append("----------------------------------\n");
        }

        // Получение баланса (Moralis) и данных AML (Scorechain)
        String balance = getWalletBalance(target, chainId);
        ScorechainResponse aml = callScorechain(target, foundChain.getChainName());

        // Технический аудит смарт-контракта/адреса (GoPlus)
        try {
            GoPlusResponse goPlus = webClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .path("/api/v1/address_security/" + target)
                            .queryParam("chain_id", chainId)
                            .build())
                    .retrieve()
                    .bodyToMono(GoPlusResponse.class)
                    .block();

            // ФОРМИРОВАНИЕ ОТЧЕТА
            StringBuilder report = new StringBuilder();
            report.append("🔍 ПОЛНЫЙ АУДИТ КОШЕЛЬКА: ").append(target).append("\n");
            report.append("🌐 Сеть: ").append(foundChain.getChainName()).append("\n");
            report.append("💰 Текущий баланс: ").append(balance).append(" ").append(foundChain.getChainSymbol()).append("\n");
            report.append("----------------------------------\n");

            // Секция внутренней БД
            if (internalDbInfo.length() > 0) report.append(internalDbInfo);

            // Секция Scorechain
            report.append("⚖️ ПРОВЕРКА ЗАКОННОСТИ (Scorechain):\n");
            if (aml != null && aml.isSanctioned()) {
                report.append("🚫 ОБНАРУЖЕНЫ САНКЦИИ! Этот адрес в черном списке.\n");
                if (aml.getTags() != null) report.append("🏷️ Метки: ").append(aml.getTags()).append("\n");
            } else if (aml == null) {
                report.append("⚠️ Данные AML временно недоступны.\n");
            } else {
                report.append("✅ Санкционных ограничений не найдено.\n");
            }
            report.append("----------------------------------\n");

            // Секция GoPlus
            report.append("🛡️ ТЕХНИЧЕСКИЙ АНАЛИЗ (GoPlus):\n");
            boolean isTechnicalScam = false;
            if (goPlus != null && goPlus.getResult() != null) {
                var res = goPlus.getResult();
                isTechnicalScam = "1".equals(res.getPhishingActivities()) ||
                        "1".equals(res.getSanctioned()) ||
                        "1".equals(res.getCyberCrime()) ||
                        "1".equals(res.getBlacklistDoubt());

                if (isTechnicalScam) {
                    report.append("❌ ВНИМАНИЕ! Найдены технические угрозы:\n");
                    if ("1".equals(res.getPhishingActivities())) report.append("- Фишинг 🎣\n");
                    if ("1".equals(res.getCyberCrime())) report.append("- Киберпреступность 💻\n");
                    if ("1".equals(res.getBlacklistDoubt())) report.append("- Подозрительная активность ⚠️\n");
                } else {
                    report.append("✅ Технических уязвимостей не найдено.\n");
                }
            }
            report.append("----------------------------------\n");

            // Итоговый вердикт
            boolean totalDanger = isTechnicalScam || (aml != null && aml.isSanctioned()) || !internalReports.isEmpty();
            report.append("📢 ВЕРДИКТ: ").append(totalDanger ? "⛔️ ОПАСНО! НЕ ИСПОЛЬЗОВАТЬ!" : "🟢 БЕЗОПАСНО");

            return report.toString();

        } catch (Exception e) {
            return "❌ Критическая ошибка при анализе: " + e.getMessage();
        }
    }

    /**
     * Проверка безопасности URL-ссылки через API VirusTotal
     */
    public String checkUrl(String url) {
        try {
            // VirusTotal требует URL в формате Base64 без знаков '='
            String urlId = java.util.Base64.getUrlEncoder()
                    .encodeToString(url.getBytes())
                    .replace("=", "");

            VirusTotalResponse response = webClient.get()
                    .uri("https://www.virustotal.com/api/v3/urls/" + urlId)
                    .header("x-apikey", vtKey)
                    .retrieve()
                    .bodyToMono(VirusTotalResponse.class)
                    .block();

            if (response == null || response.getData() == null) return "⚠️ Данные по ссылке не найдены.";

            var stats = response.getData().getAttributes().getLast_analysis_stats();
            int malicious = stats.getOrDefault("malicious", 0);
            int suspicious = stats.getOrDefault("suspicious", 0);

            StringBuilder report = new StringBuilder();
            report.append("🌐 АНАЛИЗ ССЫЛКИ: ").append(url).append("\n");
            report.append("🛡️ Вердикт VirusTotal:\n");

            if (malicious > 0 || suspicious > 0) {
                report.append("❌ ОПАСНО! Обнаружена угроза!\n");
                report.append("- Вредоносных пометок: ").append(malicious).append("\n");
                report.append("- Подозрительных пометок: ").append(suspicious).append("\n");
                report.append("РЕКОМЕНДАЦИЯ: Не переходите по этой ссылке!");
            } else {
                report.append("✅ Ссылка выглядит безопасной (антивирусы не нашли угроз).\n");
            }
            return report.toString();
        } catch (Exception e) {
            return "❌ Ошибка при проверке ссылки: " + e.getMessage();
        }
    }

    /**
     * Сохранение новой жалобы в локальную базу данных
     * Сбрасывает кеш для данного адреса, чтобы при следующей проверке данные обновились
     */
    @CacheEvict(value = "walletChecks", allEntries = true)
    public void addReport(WalletReport report) {
        reportRepository.save(report);
    }

    //
    // ПРИВАТНЫЕ ВСПОМОГАТЕЛЬНЫЕ МЕТОДЫ (ВНУТРЕННЯЯ ЛОГИКА)
    //

    /**
     * Запрос к API Scorechain
     */
    private ScorechainResponse callScorechain(String target, String chainName) {
        try {
            return webClient.get()
                    .uri("https://api.scorechain.com/v1/" + chainName.toLowerCase() + "/addresses/" + target)
                    .header("X-API-KEY", scorechainKey)
                    .retrieve()
                    .bodyToMono(ScorechainResponse.class)
                    .block();
        } catch (Exception e) {
            System.err.println("Scorechain API Error: " + e.getMessage());
            return null;
        }
    }

    /**
     * Запрос к Moralis API
     */
    private String getWalletBalance(String target, String chainId) {
        try {
            // Преобразование Decimal Chain ID в Hex для Moralis (напр. 1 -> 0x1)
            String hexChain = "0x" + Integer.toHexString(Integer.parseInt(chainId));

            MoralisBalanceResponse response = webClient.get()
                    .uri("https://deep-index.moralis.io/api/v2.2/" + target + "/balance?chain=" + hexChain)
                    .header("X-API-Key", moralisKey)
                    .retrieve()
                    .bodyToMono(MoralisBalanceResponse.class)
                    .block();

            if (response != null && response.getBalance() != null) {
                // Перевод из Wei в ETH (делим на 10^18)
                double ethBalance = Double.parseDouble(response.getBalance()) / Math.pow(10, 18);
                return String.format("%.4f", ethBalance);
            }
        } catch (Exception e) {
            System.err.println("Moralis API Error: " + e.getMessage());
            return "не удалось определить";
        }
        return "0.0000";
    }
}