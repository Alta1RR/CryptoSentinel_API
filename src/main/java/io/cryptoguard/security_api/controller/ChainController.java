package io.cryptoguard.security_api.controller;

import io.cryptoguard.security_api.Repository.ChainRepository;
import io.cryptoguard.security_api.model.Chain;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/chains")
public class ChainController {

    private final ChainRepository chainRepository;

    public ChainController(ChainRepository chainRepository) {
        this.chainRepository = chainRepository;
    }

    @GetMapping("/search")
    public List<Chain> searchChains(@RequestParam String name) {
        return chainRepository.findByChainNameContainingIgnoreCase(name);
    }
}