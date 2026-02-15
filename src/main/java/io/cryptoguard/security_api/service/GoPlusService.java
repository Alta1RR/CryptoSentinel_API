package io.cryptoguard.security_api.service;

import io.cryptoguard.security_api.Repository.ChainRepository;
import io.cryptoguard.security_api.dto.GoPlusResponse;
import io.cryptoguard.security_api.model.Chain;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;

import java.util.List;

@Service
public class GoPlusService {

    private final WebClient webClient;
    private final ChainRepository chainRepository;

    public GoPlusService(WebClient.Builder builder, ChainRepository chainRepository) {
        // Настройка клиента для работы через VPN
        HttpClient httpClient = HttpClient.create()
                .resolver(io.netty.resolver.DefaultAddressResolverGroup.INSTANCE);

        this.webClient = builder
                .clientConnector(new org.springframework.http.client.reactive.ReactorClientHttpConnector(httpClient))
                .baseUrl("https://api.gopluslabs.io")
                .defaultHeader("User-Agent", "Mozilla/5.0")
                .build();

        this.chainRepository = chainRepository;
    }

    public String checkAddress(String target, String chainName) {
        // 1. Ищем сеть в базе
        List<Chain> chains = chainRepository.findByChainNameContainingIgnoreCase(chainName);

        if (chains.isEmpty()) {
            return "❌ Ошибка: Сеть '" + chainName + "' не найдена в базе.";
        }

        Chain foundChain = chains.get(0);
        String chainId = foundChain.getChainId();

        try {
            // 2. Запрос к GoPlus
            GoPlusResponse response = webClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .path("/api/v1/address_security/" + target)
                            .queryParam("chain_id", chainId)
                            .build())
                    .retrieve()
                    .bodyToMono(GoPlusResponse.class)
                    .block();

            if (response == null || response.getResult() == null) {
                return "⚠️ Ошибка: Сервис GoPlus не вернул данные для сети " + foundChain.getChainName();
            }

            var res = response.getResult();

            // 3. Анализ угроз
            boolean isDangerous = "1".equals(res.getPhishingActivities()) ||
                    "1".equals(res.getSanctioned()) ||
                    "1".equals(res.getCyberCrime()) ||
                    "1".equals(res.getBlacklistDoubt());

            if (isDangerous) {
                String report = "⚠️ ВНИМАНИЕ! Кошелек ОПАСЕН в сети: " + foundChain.getChainName() + "\n";
                report += "----------------------------------\n";
                report += "Фишинговая активность: " + ("1".equals(res.getPhishingActivities()) ? "ДА" : "нет") + "\n";
                report += "Санкционный список: " + ("1".equals(res.getSanctioned()) ? "ДА" : "нет") + "\n";
                report += "Киберпреступность: " + ("1".equals(res.getCyberCrime()) ? "ДА" : "нет") + "\n";
                report += "Подозрительный (Blacklist): " + ("1".equals(res.getBlacklistDoubt()) ? "ДА" : "нет") + "\n";
                report += "----------------------------------\n";
                return report;
            }

            return "✅ Адрес " + target + " чист в сети " + foundChain.getChainName();

        } catch (Exception e) {
            return "❌ Ошибка при запросе к API: " + e.getMessage();
        }
    }
}
